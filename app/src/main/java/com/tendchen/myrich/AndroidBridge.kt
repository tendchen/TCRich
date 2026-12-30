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
    private var femaleVoice: Voice? = null
    private var maleVoice: Voice? = null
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
                // Google Neural / High-quality Taiwanese Mandarin voices (ctc, cte = natural female; ctd, tpe = natural male)
                if (n.contains("network")) score += 180
                if (n.contains("cmn-tw") || n.contains("zh-tw")) score += 120
                if (n.contains("neural") || n.contains("wavenet") || n.contains("natural")) score += 220
                if (n.contains("local")) score += 80
                if (v.latency <= Voice.LATENCY_NORMAL) score += 25
                return score
            }

            val sorted = twVoices.sortedByDescending { voiceScore(it) }
            defaultTwVoice = sorted.firstOrNull()

            // Identify best natural female & male zh-TW voices (Google cmn-tw-x-ctc/cte/tpd = female, ctd/tpe = male)
            femaleVoice = sorted.firstOrNull { v ->
                val n = v.name.lowercase(Locale.ROOT)
                n.contains("ctc") || n.contains("cte") || n.contains("tpd") || n.contains("female") || n.contains("f0")
            } ?: defaultTwVoice

            maleVoice = sorted.firstOrNull { v ->
                val n = v.name.lowercase(Locale.ROOT)
                n.contains("ctd") || n.contains("tpe") || n.contains("male") || n.contains("m0")
            } ?: sorted.firstOrNull { it.name != femaleVoice?.name } ?: defaultTwVoice

            defaultTwVoice?.let { engine.voice = it }
            Log.i("TCRichTTS", "Selected zh-TW voices: default=${defaultTwVoice?.name}, female=${femaleVoice?.name}, male=${maleVoice?.name}")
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
            val targetVoice = when (voiceStyle.lowercase(Locale.ROOT)) {
                "male" -> maleVoice ?: defaultTwVoice
                "child" -> femaleVoice ?: defaultTwVoice
                else -> femaleVoice ?: defaultTwVoice
            }
            if (targetVoice != null) {
                engine.voice = targetVoice
            }
            // Keep pitch & speech rate in natural human range so neural voice NEVER sounds robotic!
            val naturalPitch = when (voiceStyle.lowercase(Locale.ROOT)) {
                "child" -> pitch.coerceIn(1.04f, 1.14f)
                "male" -> if (maleVoice != null && maleVoice != femaleVoice) pitch.coerceIn(0.95f, 1.05f) else pitch.coerceIn(0.88f, 0.96f)
                else -> pitch.coerceIn(0.96f, 1.10f)
            }
            val naturalRate = rate.coerceIn(0.92f, 1.14f)
            engine.setPitch(naturalPitch)
            engine.setSpeechRate(naturalRate)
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
