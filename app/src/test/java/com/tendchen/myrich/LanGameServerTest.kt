package com.tendchen.myrich

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class LanGameServerTest {

    @Test
    fun guessMimeType_handlesWebAssets() {
        assertEquals("text/html; charset=utf-8", LanGameServer.guessMimeType("index.html"))
        assertEquals("text/css; charset=utf-8", LanGameServer.guessMimeType("css/style.css"))
        assertEquals("application/javascript; charset=utf-8", LanGameServer.guessMimeType("js/engine.js"))
        assertEquals("application/json; charset=utf-8", LanGameServer.guessMimeType("map.json"))
    }

    @Test
    fun webAssets_allRequiredFilesExist() {
        val webRoot = File("src/main/assets/web")
        val required = listOf(
            "index.html",
            "css/style.css",
            "js/data-characters.js",
            "js/data-events.js",
            "js/data-maps.js",
            "js/audio.js",
            "js/storage.js",
            "js/engine.js",
            "js/renderer.js",
            "js/minigames.js",
            "js/multiplayer.js",
            "js/ui.js"
        )
        for (rel in required) {
            val file = File(webRoot, rel)
            assertTrue("Missing web asset: ${file.absolutePath}", file.exists() && file.length() > 100)
        }
    }
}
