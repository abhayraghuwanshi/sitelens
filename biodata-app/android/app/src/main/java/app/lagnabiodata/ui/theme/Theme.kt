package app.lagnabiodata.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.lagnabiodata.R

/*
 * The whole look of the app: colours, letters, corners and spacing. To apply a new design, change this
 * file (and window_background in res/values/themes.xml). Screens must not contain any of these values.
 * The look of the biodatas themselves is separate: it comes from the templates in the config.
 */

private val Colours = lightColorScheme(
    primary = Color(0xFF7A1F2B),
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFFF6DEDB),
    onPrimaryContainer = Color(0xFF3B0A11),
    secondary = Color(0xFF6B5B45),
    onSecondary = Color(0xFFFFFFFF),
    secondaryContainer = Color(0xFFF1E6D6),
    onSecondaryContainer = Color(0xFF2B2114),
    tertiary = Color(0xFF2F6B4F),
    onTertiary = Color(0xFFFFFFFF),
    tertiaryContainer = Color(0xFFD9EFE2),
    onTertiaryContainer = Color(0xFF0C3320),
    background = Color(0xFFFBF7F2),
    onBackground = Color(0xFF231F1B),
    surface = Color(0xFFFBF7F2),
    onSurface = Color(0xFF231F1B),
    surfaceVariant = Color(0xFFEFE7DC),
    onSurfaceVariant = Color(0xFF544B41),
    surfaceContainer = Color(0xFFFFFFFF),
    surfaceContainerHigh = Color(0xFFFFFFFF),
    outline = Color(0xFF857A6E),
    outlineVariant = Color(0xFFDDD2C5),
    error = Color(0xFFB3261E),
)

private val Letters = FontFamily(
    Font(R.font.mukta_regular, FontWeight.Normal),
    Font(R.font.mukta_semibold, FontWeight.SemiBold),
    Font(R.font.mukta_bold, FontWeight.Bold),
)

/** Devanagari has marks above and below the line, so lines are set further apart than for English. */
private fun style(size: Int, line: Int, weight: FontWeight = FontWeight.Normal) =
    TextStyle(fontFamily = Letters, fontSize = size.sp, lineHeight = line.sp, fontWeight = weight)

private val Text = Typography(
    displayLarge = style(40, 56, FontWeight.Bold),
    displayMedium = style(36, 52, FontWeight.Bold),
    displaySmall = style(32, 46, FontWeight.Bold),
    headlineLarge = style(30, 44, FontWeight.Bold),
    headlineMedium = style(27, 40, FontWeight.Bold),
    headlineSmall = style(24, 36, FontWeight.Bold),
    titleLarge = style(22, 34, FontWeight.SemiBold),
    titleMedium = style(19, 30, FontWeight.SemiBold),
    titleSmall = style(17, 27, FontWeight.SemiBold),
    bodyLarge = style(18, 29),
    bodyMedium = style(17, 27),
    bodySmall = style(15, 24),
    labelLarge = style(18, 28, FontWeight.SemiBold),
    labelMedium = style(15, 23, FontWeight.SemiBold),
    labelSmall = style(14, 22, FontWeight.SemiBold),
)

private val Corners = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(14.dp),
    large = RoundedCornerShape(18.dp),
    extraLarge = RoundedCornerShape(24.dp),
)

data class Spacing(
    val xs: Dp = 4.dp,
    val s: Dp = 8.dp,
    val m: Dp = 16.dp,
    val l: Dp = 24.dp,
    val xl: Dp = 32.dp,
    /** Smallest height of anything that can be tapped. */
    val touch: Dp = 56.dp,
    /** Widest a column of text or fields gets on a tablet. */
    val column: Dp = 560.dp,
    val card: Dp = 320.dp,
    val line: Dp = 1.dp,
)

private val LocalSpacing = staticCompositionLocalOf { Spacing() }

object LagnaTheme {
    val space: Spacing @Composable @ReadOnlyComposable get() = LocalSpacing.current
}

@Composable
fun LagnaTheme(content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalSpacing provides Spacing()) {
        MaterialTheme(colorScheme = Colours, typography = Text, shapes = Corners, content = content)
    }
}
