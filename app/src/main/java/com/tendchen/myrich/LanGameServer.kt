package com.tendchen.myrich

import android.content.Context
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Pure-Kotlin embedded HTTP + RFC 6455 WebSocket Server.
 * - Serves `assets/web/` over HTTP so PC/iPhone/browser players on the same Wi-Fi can join instantly!
 * - Handles `/ws` WebSocket rooms for real-time multiplayer state sync & lobby coordination!
 */
class LanGameServer(private val context: Context) {

    data class ClientInfo(
        val socket: Socket,
        val out: OutputStream,
        @Volatile var peerId: String = "",
        @Volatile var name: String = "玩家",
        @Volatile var charId: String = "aming",
        @Volatile var isHost: Boolean = false
    )

    private var serverSocket: ServerSocket? = null
    private val running = AtomicBoolean(false)
    private val executor = Executors.newCachedThreadPool()
    private val clients = ConcurrentHashMap<Socket, ClientInfo>()

    @Volatile var port: Int = 8765
        private set
    @Volatile var roomName: String = "台灣大富翁房間"
    @Volatile var mapId: String = "grand_taiwan"
    @Volatile var hostIp: String = "127.0.0.1"

    fun getPlayerCount(): Int = maxOf(1, clients.size)

    fun start(roomName: String, mapId: String, hostIp: String, preferredPort: Int = 8765): Int {
        stop()
        this.roomName = roomName
        this.mapId = mapId
        this.hostIp = hostIp

        var boundSocket: ServerSocket? = null
        for (p in preferredPort..(preferredPort + 10)) {
            try {
                val ss = ServerSocket()
                ss.reuseAddress = true
                ss.bind(InetSocketAddress(p))
                boundSocket = ss
                this.port = p
                break
            } catch (_: Exception) {
            }
        }
        val ss = boundSocket ?: throw IllegalStateException("無法綁定區網通訊埠")
        serverSocket = ss
        running.set(true)

        executor.execute {
            while (running.get()) {
                try {
                    val client = ss.accept()
                    client.tcpNoDelay = true
                    executor.execute { handleConnection(client) }
                } catch (_: Exception) {
                    if (!running.get()) break
                }
            }
        }
        return this.port
    }

    fun stop() {
        running.set(false)
        for (sock in clients.keys) {
            try { sock.close() } catch (_: Exception) {}
        }
        clients.clear()
        try { serverSocket?.close() } catch (_: Exception) {}
        serverSocket = null
    }

    private fun handleConnection(socket: Socket) {
        try {
            val input = BufferedInputStream(socket.getInputStream())
            val output = socket.getOutputStream()

            val headerText = readHttpHeaders(input) ?: run {
                socket.close()
                return
            }
            val lines = headerText.split("\r\n")
            if (lines.isEmpty()) {
                socket.close()
                return
            }
            val requestParts = lines[0].split(" ")
            val rawPath = if (requestParts.size >= 2) requestParts[1] else "/"
            val path = rawPath.substringBefore('?')

            val headers = HashMap<String, String>()
            for (i in 1 until lines.size) {
                val idx = lines[i].indexOf(':')
                if (idx > 0) {
                    headers[lines[i].substring(0, idx).trim().lowercase()] =
                        lines[i].substring(idx + 1).trim()
                }
            }

            val upgrade = headers["upgrade"]?.lowercase()
            val wsKey = headers["sec-websocket-key"]
            if (upgrade == "websocket" && !wsKey.isNullOrEmpty()) {
                handleWebSocket(socket, input, output, wsKey)
            } else {
                handleHttpRequest(path, output)
                socket.close()
            }
        } catch (_: Exception) {
            try { socket.close() } catch (_: Exception) {}
        }
    }

    private fun readHttpHeaders(input: InputStream): String? {
        val baos = ByteArrayOutputStream()
        var state = 0
        var count = 0
        while (count < 8192) {
            val b = input.read()
            if (b == -1) return null
            baos.write(b)
            count++
            state = when {
                state == 0 && b == '\r'.code -> 1
                state == 1 && b == '\n'.code -> 2
                state == 2 && b == '\r'.code -> 3
                state == 3 && b == '\n'.code -> 4
                else -> 0
            }
            if (state == 4) break
        }
        return baos.toString("UTF-8")
    }

    private fun handleHttpRequest(path: String, output: OutputStream) {
        if (path == "/api/rooms") {
            val arr = JSONArray()
            val obj = JSONObject().apply {
                put("roomName", roomName)
                put("mapId", mapId)
                put("ip", hostIp)
                put("port", port)
                put("playerCount", getPlayerCount())
            }
            arr.put(obj)
            val body = arr.toString().toByteArray(Charsets.UTF_8)
            writeHttpResponse(output, 200, "application/json; charset=utf-8", body)
            return
        }

        val cleanPath = if (path == "/" || path.isEmpty()) "index.html" else path.trimStart('/')
        if (cleanPath.contains("..")) {
            writeHttpResponse(output, 403, "text/plain", "Forbidden".toByteArray())
            return
        }

        try {
            val bytes = context.assets.open("web/$cleanPath").use { it.readBytes() }
            writeHttpResponse(output, 200, guessMimeType(cleanPath), bytes)
        } catch (_: Exception) {
            writeHttpResponse(output, 404, "text/plain", "Not Found".toByteArray())
        }
    }

    private fun writeHttpResponse(out: OutputStream, code: Int, contentType: String, body: ByteArray) {
        val status = when (code) {
            200 -> "OK"
            403 -> "Forbidden"
            else -> "Not Found"
        }
        val header = buildString {
            append("HTTP/1.1 $code $status\r\n")
            append("Content-Type: $contentType\r\n")
            append("Content-Length: ${body.size}\r\n")
            append("Access-Control-Allow-Origin: *\r\n")
            append("Connection: close\r\n\r\n")
        }
        out.write(header.toByteArray(Charsets.US_ASCII))
        out.write(body)
        out.flush()
    }

    private fun handleWebSocket(socket: Socket, input: InputStream, output: OutputStream, wsKey: String) {
        val sha1 = MessageDigest.getInstance("SHA-1")
            .digest((wsKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").toByteArray(Charsets.US_ASCII))
        val accept = Base64.encodeToString(sha1, Base64.NO_WRAP)

        val handshake = "HTTP/1.1 101 Switching Protocols\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            "Sec-WebSocket-Accept: $accept\r\n\r\n"
        output.write(handshake.toByteArray(Charsets.US_ASCII))
        output.flush()

        val clientInfo = ClientInfo(socket, output)
        clients[socket] = clientInfo

        try {
            while (running.get() && !socket.isClosed) {
                val frameText = readWsTextFrame(input, output) ?: break
                processWsMessage(clientInfo, frameText)
            }
        } catch (_: Exception) {
        } finally {
            clients.remove(socket)
            try { socket.close() } catch (_: Exception) {}
            broadcastLobby()
        }
    }

    private fun readExact(input: InputStream, len: Int): ByteArray? {
        val buf = ByteArray(len)
        var read = 0
        while (read < len) {
            val r = input.read(buf, read, len - read)
            if (r == -1) return null
            read += r
        }
        return buf
    }

    private fun readWsTextFrame(input: InputStream, output: OutputStream): String? {
        while (true) {
            val b0 = input.read()
            if (b0 == -1) return null
            val b1 = input.read()
            if (b1 == -1) return null

            val opcode = b0 and 0x0F
            val masked = (b1 and 0x80) != 0
            var payloadLen = (b1 and 0x7F).toLong()

            if (payloadLen == 126L) {
                val ext = readExact(input, 2) ?: return null
                payloadLen = (((ext[0].toInt() and 0xFF) shl 8) or (ext[1].toInt() and 0xFF)).toLong()
            } else if (payloadLen == 127L) {
                val ext = readExact(input, 8) ?: return null
                payloadLen = 0L
                for (i in 0..7) {
                    payloadLen = (payloadLen shl 8) or (ext[i].toInt() and 0xFF).toLong()
                }
            }

            val maskKey = if (masked) (readExact(input, 4) ?: return null) else null
            if (payloadLen > 4 * 1024 * 1024) return null // Safety cap 4MB
            val payload = readExact(input, payloadLen.toInt()) ?: return null
            if (maskKey != null) {
                for (i in payload.indices) {
                    payload[i] = (payload[i].toInt() xor maskKey[i % 4].toInt()).toByte()
                }
            }

            when (opcode) {
                0x8 -> return null // Close
                0x9 -> { // Ping -> Pong
                    synchronized(output) {
                        output.write(byteArrayOf(0x8A.toByte(), 0x00))
                        output.flush()
                    }
                }
                0x1 -> return String(payload, Charsets.UTF_8)
                else -> {}
            }
        }
    }

    private fun sendWsText(info: ClientInfo, text: String) {
        val payload = text.toByteArray(Charsets.UTF_8)
        val header = when {
            payload.size < 126 -> byteArrayOf(0x81.toByte(), payload.size.toByte())
            payload.size < 65536 -> byteArrayOf(
                0x81.toByte(), 126.toByte(),
                ((payload.size shr 8) and 0xFF).toByte(),
                (payload.size and 0xFF).toByte()
            )
            else -> {
                val h = ByteArray(10)
                h[0] = 0x81.toByte()
                h[1] = 127.toByte()
                val len = payload.size.toLong()
                for (i in 0..7) {
                    h[9 - i] = ((len shr (i * 8)) and 0xFF).toByte()
                }
                h
            }
        }
        try {
            synchronized(info.out) {
                info.out.write(header)
                info.out.write(payload)
                info.out.flush()
            }
        } catch (_: Exception) {
        }
    }

    private fun broadcastText(text: String, excludeSocket: Socket? = null) {
        for ((sock, info) in clients) {
            if (sock != excludeSocket) {
                sendWsText(info, text)
            }
        }
    }

    private fun broadcastLobby() {
        val arr = JSONArray()
        for (info in clients.values) {
            if (info.peerId.isNotEmpty()) {
                arr.put(JSONObject().apply {
                    put("peerId", info.peerId)
                    put("name", info.name)
                    put("charId", info.charId)
                    put("isHost", info.isHost)
                })
            }
        }
        val msg = JSONObject().apply {
            put("type", "lobby_update")
            put("room", JSONObject().apply {
                put("roomName", roomName)
                put("mapId", mapId)
                put("hostUrl", "http://$hostIp:$port")
                put("players", arr)
            })
        }
        broadcastText(msg.toString())
    }

    private fun processWsMessage(sender: ClientInfo, raw: String) {
        try {
            val json = JSONObject(raw)
            when (json.optString("type")) {
                "hello", "profile_update" -> {
                    sender.peerId = json.optString("peerId", sender.peerId)
                    sender.name = json.optString("name", sender.name)
                    sender.charId = json.optString("charId", sender.charId)
                    if (json.optBoolean("isHost", false)) sender.isHost = true
                    broadcastLobby()
                }
                "host_config" -> {
                    if (json.has("roomName")) roomName = json.optString("roomName", roomName)
                    if (json.has("mapId")) mapId = json.optString("mapId", mapId)
                    broadcastLobby()
                }
                "state_sync" -> broadcastText(raw, excludeSocket = sender.socket)
                "game_start", "client_action", "emote" -> broadcastText(raw, excludeSocket = null)
            }
        } catch (_: Exception) {
        }
    }

    companion object {
        fun guessMimeType(path: String): String = when {
            path.endsWith(".html") -> "text/html; charset=utf-8"
            path.endsWith(".css") -> "text/css; charset=utf-8"
            path.endsWith(".js") -> "application/javascript; charset=utf-8"
            path.endsWith(".json") -> "application/json; charset=utf-8"
            path.endsWith(".svg") -> "image/svg+xml"
            path.endsWith(".png") -> "image/png"
            else -> "application/octet-stream"
        }
    }
}
