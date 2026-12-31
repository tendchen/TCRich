package com.tendchen.myrich

import android.content.Context
import android.media.AudioAttributes
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.util.Log
import android.webkit.JavascriptInterface
import org.json.JSONObject
import java.io.File
import java.util.Locale

class AndroidBridge(
    private val context: Context,
    private val lanServer: LanGameServer,
    private val lanDiscovery: LanDiscoveryManager,
    private val onTtsDone: (String) -> Unit = {}
) : TextToSpeech.OnInitListener {

    private var tts: TextToSpeech? = null
    @Volatile private var ttsReady = false
    private var triedGoogleEngine = false
    private var femaleVoices: List<Voice> = emptyList()
    private var maleVoices: List<Voice> = emptyList()
    private var defaultTwVoice: Voice? = null
    private val saveDir = File(context.filesDir, "tcrich_data").apply { mkdirs() }

    init {
        initTtsEngine(preferGoogle = true)
    }

    private fun initTtsEngine(preferGoogle: Boolean) {
        try {
            if (preferGoogle && isGoogleTtsInstalled()) {
                triedGoogleEngine = true
                tts = TextToSpeech(context.applicationContext, this, GOOGLE_TTS_PACKAGE)
            } else {
                triedGoogleEngine = false
                tts = TextToSpeech(context.applicationContext, this)
            }
        } catch (_: Exception) {
            try {
                triedGoogleEngine = false
                tts = TextToSpeech(context.applicationContext, this)
            } catch (_: Exception) {
            }
        }
    }

    private fun isGoogleTtsInstalled(): Boolean {
        return try {
            context.packageManager.getPackageInfo(GOOGLE_TTS_PACKAGE, 0)
            true
        } catch (_: Exception) {
            false
        }
    }

    override fun onInit(status: Int) {
        if (status != TextToSpeech.SUCCESS) {
            // If Google TTS failed to bind, gracefully fall back to system default TTS
            if (triedGoogleEngine) {
                triedGoogleEngine = false
                try { tts?.shutdown() } catch (_: Exception) {}
                initTtsEngine(preferGoogle = false)
            }
            return
        }

        val engine = tts ?: return
        try {
            engine.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_GAME)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
        } catch (_: Exception) {}

        val twLocale = Locale.TAIWAN
        val res = engine.setLanguage(twLocale)
        if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
            engine.setLanguage(Locale.TRADITIONAL_CHINESE)
        }

        selectBestTaiwanVoices(engine)

        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}

            override fun onDone(utteranceId: String?) {
                if (utteranceId != null) onTtsDone(utteranceId)
            }

            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) {
                if (utteranceId != null) onTtsDone(utteranceId)
            }

            override fun onError(utteranceId: String?, errorCode: Int) {
                if (utteranceId != null) onTtsDone(utteranceId)
            }

            override fun onStop(utteranceId: String?, interrupted: Boolean) {
                if (utteranceId != null) onTtsDone(utteranceId)
            }
        })
        ttsReady = true
    }

    private fun selectBestTaiwanVoices(engine: TextToSpeech) {
        try {
            val allVoices = engine.voices ?: return
            // Filter zh-TW / cmn-TW voices that are actually installed/usable
            val twVoices = allVoices.filter { v ->
                val lang = v.locale.language.lowercase(Locale.ROOT)
                val country = v.locale.country.uppercase(Locale.ROOT)
                val name = v.name.lowercase(Locale.ROOT)
                val isNotInstalled = v.features?.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) == true
                !isNotInstalled && (
                    ((lang == "zh" || lang == "cmn") && country == "TW") ||
                    name.contains("cmn-tw") || name.contains("zh-tw")
                )
            }
            if (twVoices.isEmpty()) return

            // Score voices: prefer neural/network or high-quality local voices, avoid robotic low-quality voices
            fun voiceScore(v: Voice): Int {
                val n = v.name.lowercase(Locale.ROOT)
                var score = v.quality
                // Google Neural / High-quality Taiwanese Mandarin voices (ctc, cte, tpd = female; ctd, tpe = male)
                if (n.contains("network")) score += 180
                if (n.contains("cmn-tw") || n.contains("zh-tw")) score += 120
                if (n.contains("neural") || n.contains("wavenet") || n.contains("natural")) score += 220
                if (n.contains("local")) score += 80
                if (v.latency <= Voice.LATENCY_NORMAL) score += 25
                return score
            }

            // Extract speaker family key so we keep ONE best-quality version per distinct voice actor
            // (e.g. "cmn-tw-x-ctc-network" and "cmn-tw-x-ctc-local" -> family "cmn-tw-x-ctc")
            fun speakerFamily(v: Voice): String {
                return v.name.lowercase(Locale.ROOT)
                    .replace("-network", "")
                    .replace("-local", "")
                    .replace("_network", "")
                    .replace("_local", "")
            }

            val sorted = twVoices.sortedByDescending { voiceScore(it) }
            val distinctSpeakers = LinkedHashMap<String, Voice>()
            for (v in sorted) {
                val fam = speakerFamily(v)
                if (!distinctSpeakers.containsKey(fam)) {
                    distinctSpeakers[fam] = v
                }
            }
            val uniqueList = distinctSpeakers.values.toList()
            defaultTwVoice = uniqueList.firstOrNull() ?: sorted.firstOrNull()

            fun isMaleName(name: String): Boolean {
                val n = name.lowercase(Locale.ROOT)
                return n.contains("ctd") || n.contains("tpe") || n.contains("male") ||
                    n.contains("-m0") || n.contains("_m0") || n.contains("yunjhe") || n.contains("zhiwei")
            }

            fun isFemaleName(name: String): Boolean {
                val n = name.lowercase(Locale.ROOT)
                return n.contains("ctc") || n.contains("cte") || n.contains("tpd") || n.contains("female") ||
                    n.contains("-f0") || n.contains("_f0") || n.contains("hsiao") || n.contains("meijia")
            }

            val males = uniqueList.filter { isMaleName(it.name) }
            val females = uniqueList.filter { isFemaleName(it.name) }
            val others = uniqueList.filter { !isMaleName(it.name) && !isFemaleName(it.name) }

            femaleVoices = (females + others).ifEmpty { listOfNotNull(defaultTwVoice) }
            maleVoices = males

            defaultTwVoice?.let { engine.voice = it }
            Log.i(
                "TCRichTTS",
                "Discovered zh-TW speakers: female=${femaleVoices.map { it.name }}, male=${maleVoices.map { it.name }}"
            )
        } catch (_: Exception) {
        }
    }

    private fun cleanSpeechText(raw: String): String {
        // Remove emojis and noisy UI symbols while preserving natural Chinese text & punctuation
        return raw
            .replace(Regex("[\\p{So}\\p{Cs}]+"), "")
            .replace("｜", "，")
            .replace("|", "，")
            .replace("～", "，")
            .replace("~", "，")
            .replace(Regex("\\s+"), " ")
            .trim()
    }

    @JavascriptInterface
    fun speak(text: String, pitch: Float, rate: Float) {
        speakWithVoice("tcrich_${System.currentTimeMillis()}", text, pitch, rate, "female")
    }

    @JavascriptInterface
    fun speakWithId(utteranceId: String, text: String, pitch: Float, rate: Float): Boolean {
        return speakWithVoice(utteranceId, text, pitch, rate, "female")
    }

    @JavascriptInterface
    fun speakWithVoice(utteranceId: String, text: String, pitch: Float, rate: Float, voiceStyle: String): Boolean {
        if (!ttsReady || text.isBlank()) return false
        val clean = cleanSpeechText(text)
        if (clean.isBlank()) return false
        return try {
            val engine = tts ?: return false
            val style = voiceStyle.lowercase(Locale.ROOT).trim()
            val wantsMale = style == "male" || style.startsWith("male_")
            val hasTrueMale = maleVoices.isNotEmpty()

            val targetVoice: Voice? = when (style) {
                "male_deep" -> maleVoices.getOrNull(1) ?: maleVoices.firstOrNull() ?: defaultTwVoice
                "male_young" -> maleVoices.firstOrNull() ?: defaultTwVoice
                "male_energetic" -> maleVoices.getOrNull(if (maleVoices.size > 1) 0 else 0) ?: defaultTwVoice
                "male" -> maleVoices.firstOrNull() ?: defaultTwVoice
                "child" -> femaleVoices.getOrNull(1) ?: femaleVoices.firstOrNull() ?: defaultTwVoice
                "female_bright" -> femaleVoices.getOrNull(1) ?: femaleVoices.firstOrNull() ?: defaultTwVoice
                "female_mature" -> femaleVoices.getOrNull(2) ?: femaleVoices.lastOrNull() ?: defaultTwVoice
                "female_elder" -> femaleVoices.getOrNull(2) ?: femaleVoices.firstOrNull() ?: defaultTwVoice
                "female_warm" -> femaleVoices.firstOrNull() ?: defaultTwVoice
                else -> femaleVoices.firstOrNull() ?: defaultTwVoice
            }
            if (targetVoice != null) {
                engine.voice = targetVoice
            }

            // Wide expressive pitch & speech rate so every character has an unmistakable vocal personality!
            val expressivePitch = if (wantsMale && !hasTrueMale) {
                // Device only has female zh-TW voices: shift pitch lower so male characters clearly sound masculine
                (pitch * 0.78f).coerceIn(0.56f, 1.12f)
            } else if (style == "child") {
                pitch.coerceIn(1.18f, 1.62f)
            } else if (wantsMale) {
                pitch.coerceIn(0.62f, 1.44f)
            } else {
                pitch.coerceIn(0.72f, 1.56f)
            }
            val expressiveRate = rate.coerceIn(0.76f, 1.36f)
            engine.setPitch(expressivePitch)
            engine.setSpeechRate(expressiveRate)
            val result = engine.speak(clean, TextToSpeech.QUEUE_FLUSH, null, utteranceId)
            result == TextToSpeech.SUCCESS
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun stopSpeak() {
        try {
            tts?.stop()
        } catch (_: Exception) {
        }
    }

    @JavascriptInterface
    fun vibrate(ms: Long) {
        try {
            val duration = ms.coerceIn(10L, 400L)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                vm?.defaultVibrator?.vibrate(VibrationEffect.createOneShot(duration, VibrationEffect.DEFAULT_AMPLITUDE))
            } else {
                @Suppress("DEPRECATION")
                val v = context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                v?.vibrate(VibrationEffect.createOneShot(duration, VibrationEffect.DEFAULT_AMPLITUDE))
            }
        } catch (_: Exception) {
        }
    }

    @JavascriptInterface
    fun saveData(key: String, value: String): Boolean {
        return try {
            val safeName = key.replace(Regex("[^a-zA-Z0-9_\\-]"), "_") + ".json"
            File(saveDir, safeName).writeText(value, Charsets.UTF_8)
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun loadData(key: String): String {
        return try {
            val safeName = key.replace(Regex("[^a-zA-Z0-9_\\-]"), "_") + ".json"
            val f = File(saveDir, safeName)
            if (f.exists()) f.readText(Charsets.UTF_8) else ""
        } catch (_: Exception) {
            ""
        }
    }

    @JavascriptInterface
    fun deleteData(key: String) {
        try {
            val safeName = key.replace(Regex("[^a-zA-Z0-9_\\-]"), "_") + ".json"
            File(saveDir, safeName).delete()
        } catch (_: Exception) {
        }
    }

    @JavascriptInterface
    fun getDeviceIp(): String {
        return lanDiscovery.getLocalWifiIp()
    }

    @JavascriptInterface
    fun startLanHost(roomName: String, mapId: String): String {
        return try {
            val ip = lanDiscovery.getLocalWifiIp()
            val port = lanServer.start(roomName, mapId, ip, 8765)
            lanDiscovery.startAdvertising(roomName, mapId, port) { lanServer.getPlayerCount() }
            JSONObject().apply {
                put("ok", true)
                put("roomName", roomName)
                put("mapId", mapId)
                put("ip", ip)
                put("port", port)
                put("httpUrl", "http://$ip:$port")
                put("wsUrl", "ws://127.0.0.1:$port/ws")
            }.toString()
        } catch (e: Exception) {
            JSONObject().apply {
                put("ok", false)
                put("error", e.message ?: "啟動區網主機失敗")
            }.toString()
        }
    }

    @JavascriptInterface
    fun stopLanHost() {
        lanDiscovery.stopAdvertising()
        lanServer.stop()
    }

    @JavascriptInterface
    fun startLanDiscovery() {
        lanDiscovery.startDiscovery()
    }

    @JavascriptInterface
    fun stopLanDiscovery() {
        lanDiscovery.stopDiscovery()
    }

    fun release() {
        stopSpeak()
        try { tts?.shutdown() } catch (_: Exception) {}
        tts = null
        stopLanHost()
        stopLanDiscovery()
    }

    companion object {
        private const val GOOGLE_TTS_PACKAGE = "com.google.android.tts"
    }
}
