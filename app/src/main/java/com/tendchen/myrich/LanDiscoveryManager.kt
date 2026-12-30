package com.tendchen.myrich

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import org.json.JSONArray
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Dual-mode Same-Wi-Fi Auto-Discovery:
 * 1. Android NsdManager (mDNS `_tcrich._tcp.`)
 * 2. UDP Broadcast Beacon on port 8766 (interoperates with both Android & PC Web Server!)
 */
class LanDiscoveryManager(
    context: Context,
    private val onRoomsChanged: (String) -> Unit
) {
    data class DiscoveredRoom(
        val roomName: String,
        val mapId: String,
        val ip: String,
        val port: Int,
        val playerCount: Int,
        val lastSeenMs: Long
    )

    private val nsdManager = context.getSystemService(Context.NSD_SERVICE) as? NsdManager
    private val wifiManager = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
    private var multicastLock: WifiManager.MulticastLock? = null

    private val executor = Executors.newCachedThreadPool()
    private val rooms = ConcurrentHashMap<String, DiscoveredRoom>()

    private val isAdvertising = AtomicBoolean(false)
    private val isDiscovering = AtomicBoolean(false)

    private var registrationListener: NsdManager.RegistrationListener? = null
    private var discoveryListener: NsdManager.DiscoveryListener? = null
    private var listenUdpSocket: DatagramSocket? = null

    fun getLocalWifiIp(): String {
        try {
            val interfaces = NetworkInterface.getNetworkInterfaces()
            while (interfaces.hasMoreElements()) {
                val nif = interfaces.nextElement()
                if (!nif.isUp || nif.isLoopback) continue
                val addrs = nif.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (!addr.isLoopbackAddress && addr is Inet4Address) {
                        val ip = addr.hostAddress ?: continue
                        if (ip.startsWith("192.168.") || ip.startsWith("10.") || ip.startsWith("172.")) {
                            return ip
                        }
                    }
                }
            }
        } catch (_: Exception) {
        }
        return "127.0.0.1"
    }

    fun startAdvertising(roomName: String, mapId: String, port: Int, playerCountProvider: () -> Int) {
        stopAdvertising()
        isAdvertising.set(true)
        val ip = getLocalWifiIp()

        // 1. Register mDNS NSD service
        try {
            val serviceInfo = NsdServiceInfo().apply {
                serviceName = "TCRich_${roomName.take(12)}"
                serviceType = SERVICE_TYPE
                setPort(port)
                setAttribute("roomName", roomName)
                setAttribute("mapId", mapId)
            }
            val listener = object : NsdManager.RegistrationListener {
                override fun onServiceRegistered(info: NsdServiceInfo) {}
                override fun onRegistrationFailed(info: NsdServiceInfo, errorCode: Int) {}
                override fun onServiceUnregistered(info: NsdServiceInfo) {}
                override fun onUnregistrationFailed(info: NsdServiceInfo, errorCode: Int) {}
            }
            registrationListener = listener
            nsdManager?.registerService(serviceInfo, NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (_: Exception) {
        }

        // 2. Broadcast UDP beacon every 1.5s
        executor.execute {
            var socket: DatagramSocket? = null
            try {
                socket = DatagramSocket()
                socket.broadcast = true
                val broadcastAddr = InetAddress.getByName("255.255.255.255")
                while (isAdvertising.get()) {
                    try {
                        val payload = JSONObject().apply {
                            put("app", "TCRich")
                            put("roomName", roomName)
                            put("mapId", mapId)
                            put("ip", ip)
                            put("port", port)
                            put("playerCount", playerCountProvider())
                        }.toString().toByteArray(Charsets.UTF_8)
                        val packet = DatagramPacket(payload, payload.size, broadcastAddr, UDP_DISCOVERY_PORT)
                        socket.send(packet)
                    } catch (_: Exception) {
                    }
                    Thread.sleep(1500)
                }
            } catch (_: Exception) {
            } finally {
                try { socket?.close() } catch (_: Exception) {}
            }
        }
    }

    fun stopAdvertising() {
        isAdvertising.set(false)
        registrationListener?.let {
            try { nsdManager?.unregisterService(it) } catch (_: Exception) {}
        }
        registrationListener = null
    }

    fun startDiscovery() {
        stopDiscovery()
        rooms.clear()
        isDiscovering.set(true)

        try {
            multicastLock = wifiManager?.createMulticastLock("tcrich_lan_lock")?.apply {
                setReferenceCounted(true)
                acquire()
            }
        } catch (_: Exception) {
        }

        // 1. UDP Broadcast Receiver
        executor.execute {
            try {
                val sock = DatagramSocket(null).apply {
                    reuseAddress = true
                    bind(InetSocketAddress(UDP_DISCOVERY_PORT))
                    soTimeout = 1500
                }
                listenUdpSocket = sock
                val buf = ByteArray(2048)
                while (isDiscovering.get()) {
                    try {
                        val pkt = DatagramPacket(buf, buf.size)
                        sock.receive(pkt)
                        val msg = String(pkt.data, 0, pkt.length, Charsets.UTF_8)
                        val json = JSONObject(msg)
                        if (json.optString("app") == "TCRich") {
                            val ip = json.optString("ip", pkt.address.hostAddress ?: "")
                            val port = json.optInt("port", 8765)
                            if (ip.isNotEmpty()) {
                                val room = DiscoveredRoom(
                                    roomName = json.optString("roomName", "台灣大富翁房間"),
                                    mapId = json.optString("mapId", "grand_taiwan"),
                                    ip = ip,
                                    port = port,
                                    playerCount = json.optInt("playerCount", 1),
                                    lastSeenMs = System.currentTimeMillis()
                                )
                                rooms["$ip:$port"] = room
                                emitRoomList()
                            }
                        }
                    } catch (_: Exception) {
                        pruneAndEmit()
                    }
                }
            } catch (_: Exception) {
            } finally {
                try { listenUdpSocket?.close() } catch (_: Exception) {}
                listenUdpSocket = null
            }
        }

        // 2. Android NSD Discovery
        try {
            val listener = object : NsdManager.DiscoveryListener {
                override fun onDiscoveryStarted(regType: String) {}
                override fun onServiceFound(service: NsdServiceInfo) {
                    if (service.serviceType.contains("_tcrich")) {
                        try {
                            @Suppress("DEPRECATION")
                            nsdManager?.resolveService(service, object : NsdManager.ResolveListener {
                                override fun onResolveFailed(info: NsdServiceInfo, errorCode: Int) {}
                                override fun onServiceResolved(info: NsdServiceInfo) {
                                    @Suppress("DEPRECATION")
                                    val ip = info.host?.hostAddress ?: return
                                    val port = info.port
                                    val rName = info.attributes["roomName"]?.let { String(it, Charsets.UTF_8) }
                                        ?: info.serviceName.removePrefix("TCRich_")
                                    val mId = info.attributes["mapId"]?.let { String(it, Charsets.UTF_8) }
                                        ?: "grand_taiwan"
                                    rooms["$ip:$port"] = DiscoveredRoom(
                                        roomName = rName,
                                        mapId = mId,
                                        ip = ip,
                                        port = port,
                                        playerCount = 1,
                                        lastSeenMs = System.currentTimeMillis()
                                    )
                                    emitRoomList()
                                }
                            })
                        } catch (_: Exception) {
                        }
                    }
                }

                override fun onServiceLost(service: NsdServiceInfo) {}
                override fun onDiscoveryStopped(serviceType: String) {}
                override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {}
                override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
            }
            discoveryListener = listener
            nsdManager?.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (_: Exception) {
        }
    }

    fun stopDiscovery() {
        isDiscovering.set(false)
        discoveryListener?.let {
            try { nsdManager?.stopServiceDiscovery(it) } catch (_: Exception) {}
        }
        discoveryListener = null
        try { listenUdpSocket?.close() } catch (_: Exception) {}
        listenUdpSocket = null
        try {
            if (multicastLock?.isHeld == true) multicastLock?.release()
        } catch (_: Exception) {}
        multicastLock = null
    }

    private fun pruneAndEmit() {
        val now = System.currentTimeMillis()
        var removed = false
        val it = rooms.entries.iterator()
        while (it.hasNext()) {
            if (now - it.next().value.lastSeenMs > 7000L) {
                it.remove()
                removed = true
            }
        }
        if (removed) emitRoomList()
    }

    private fun emitRoomList() {
        val arr = JSONArray()
        for (r in rooms.values) {
            arr.put(JSONObject().apply {
                put("roomName", r.roomName)
                put("mapId", r.mapId)
                put("ip", r.ip)
                put("port", r.port)
                put("playerCount", r.playerCount)
            })
        }
        onRoomsChanged(arr.toString())
    }

    companion object {
        private const val SERVICE_TYPE = "_tcrich._tcp."
        private const val UDP_DISCOVERY_PORT = 8766
    }
}
