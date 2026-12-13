package com.streamshare.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val StreamBg = Color(0xFF090C12)
val StreamSurface = Color(0xFF111622)
val StreamCard = Color(0xFF161D2C)
val StreamBorder = Color(0xFF232D42)
val StreamCyan = Color(0xFF00D4FF)
val StreamViolet = Color(0xFF7C5CFF)
val StreamEmerald = Color(0xFF10B981)
val StreamRose = Color(0xFFF43F5E)
val StreamText = Color(0xFFF1F5F9)
val StreamMuted = Color(0xFF94A3B8)

private val StreamDarkColors = darkColorScheme(
    primary = StreamCyan,
    secondary = StreamViolet,
    tertiary = StreamEmerald,
    background = StreamBg,
    surface = StreamSurface,
    surfaceVariant = StreamCard,
    outline = StreamBorder,
    error = StreamRose,
    onPrimary = StreamBg,
    onSecondary = Color.White,
    onBackground = StreamText,
    onSurface = StreamText,
    onSurfaceVariant = StreamMuted
)

@Composable
fun StreamShareTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = StreamDarkColors,
        content = content
    )
}
