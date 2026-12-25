package io.github.jao101.komposition.beta

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** Ein Fenster von unten (wie sheet in js/ui.js). form: hat Eingaben, bekommt ein × und fragt vor dem Verwerfen. */
class Blatt(val title: String, val form: Boolean, val onClose: () -> Unit, val foot: (@Composable (Blatt) -> Unit)?, val body: @Composable ColumnScope.(Blatt) -> Unit) { var dirty by mutableStateOf(false); internal var going by mutableStateOf(false); fun close() { going = true } }
class Blaetter {
  val list = mutableStateListOf<Blatt>()
  fun open(title: String, form: Boolean = false, onClose: () -> Unit = {}, foot: (@Composable (Blatt) -> Unit)? = null, body: @Composable ColumnScope.(Blatt) -> Unit) = Blatt(title, form, onClose, foot, body).also { list.add(it) }
  /** Rückfrage, "" = abbrechen */
  fun ask(title: String, text: String, opts: List<Pair<String, String>>, done: (String) -> Unit) { var k = ""
    open(title, onClose = { done(k) }) { b -> T(text, Modifier.padding(vertical = 13.dp), color = F.mu); opts.forEachIndexed { i, (o, l) -> if (i > 0) Spacer(Modifier.height(8.dp)); Knopf(l, if (i > 0) "s" else "") { k = o; b.close() } } } }
  fun leave(b: Blatt) { if (b.dirty) ask("Änderungen verwerfen?", "Deine Eingaben sind noch nicht gespeichert.", listOf("1" to "Verwerfen", "" to "Abbrechen")) { if (it == "1") b.close() } else b.close() }
}
val LocalBlaetter = staticCompositionLocalOf { Blaetter() }

@Composable
fun BlattRahmen(all: Blaetter) = all.list.forEach { b -> key(b) { EinBlatt(all, b) } }
@Composable
private fun EinBlatt(all: Blaetter, b: Blatt) {
  val move = bewegt(); val y = remember { Animatable(if (move) 1f else 0f) }; val co = rememberCoroutineScope(); var h by remember { mutableIntStateOf(1) }; val focus = LocalFocusManager.current
  LaunchedEffect(b.going) { focus.clearFocus(); if (b.going) { if (move) y.animateTo(1.05f, tween(280, easing = CubicBezierEasing(.4f, 0f, .8f, .6f))); all.list.remove(b); b.onClose() } else if (move) y.animateTo(0f, tween(420, easing = CubicBezierEasing(.2f, .9f, .25f, 1f))) }
  BackHandler(!b.going) { all.leave(b) }
  Box(Modifier.fillMaxSize().background(Color.Black.copy(.45f * (1 - y.value).coerceIn(0f, 1f))).tap("Schliessen") { if (!b.going) all.leave(b) }.imePadding(), Alignment.BottomCenter) {
    Column(Modifier.widthIn(max = 600.dp).fillMaxWidth().heightIn(max = (LocalConfiguration.current.screenHeightDp * .88f).dp).onSizeChanged { h = it.height }.graphicsLayer { translationY = y.value * h }.clip(RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp)).background(F.card).tap(role = Role.Image) {}.semantics { paneTitle = b.title }) {
      Box(Modifier.fillMaxWidth().height(32.dp).draggable(rememberDraggableState { d -> co.launch { y.snapTo((y.value + d / h).coerceAtLeast(0f)) } }, Orientation.Vertical, onDragStopped = { v -> if (y.value * h > 130 * 2.6 || v > 1400) all.leave(b); if (!b.going) co.launch { y.animateTo(0f, spring(.72f, 380f)) } }), Alignment.Center) { Box(Modifier.size(38.dp, 5.dp).clip(Pill).background(F.mu.copy(.35f))) }
      Box(Modifier.weight(1f, false)) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 18.dp)) { T(b.title, Modifier.padding(end = if (b.form) 44.dp else 0.dp), 19, 700, lh = 1.2); b.body(this, b); if (b.foot == null) Spacer(Modifier.navigationBarsPadding().height(20.dp)) }
        if (b.form) Box(Modifier.align(Alignment.TopEnd).padding(end = 10.dp).size(44.dp).offset(y = (-10).dp).clip(RoundedCornerShape(12.dp)).background(F.card).tap { all.leave(b) }.semantics { contentDescription = "Schliessen" }, Alignment.Center) { Symbol("x", 18.dp, F.mu) }
      }
      b.foot?.let { f -> Column(Modifier.navigationBarsPadding().padding(start = 18.dp, end = 18.dp, top = 10.dp, bottom = 20.dp)) { f(b) } }
    }
  }
}

// ---- Felder ----
@Composable
private fun Taste(label: String, text: String, empty: Boolean, titel: Boolean = true, onClick: () -> Unit) { if (titel) Mu(label, Modifier.padding(top = 12.dp, bottom = 4.dp)); Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(F.soft).tap(onClick = onClick).semantics(true) { contentDescription = "$label: $text" }.padding(15.dp, 14.dp), verticalAlignment = Alignment.CenterVertically) { T(text, Modifier.weight(1f), color = if (empty) F.mu else F.tx, lines = 1); Pfeil(false) } }
class Gruppe(val name: String, val list: List<Pair<String, String>>)
/** Auswahl aus einer Liste (statt <select>) */
@Composable
fun Wahl(label: String, value: String, groups: List<Gruppe>, titel: Boolean = true, onPick: (String) -> Unit) { val all = LocalBlaetter.current; val now = groups.firstNotNullOfOrNull { g -> g.list.firstOrNull { it.first == value } }
  Taste(label, now?.second ?: "", false, titel) { all.open(label) { b -> Spacer(Modifier.height(8.dp)); groups.forEach { g -> if (g.name.isNotEmpty()) Mu(g.name, Modifier.padding(top = 12.dp)); g.list.forEach { (k, t) -> Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).tap(role = Role.RadioButton) { onPick(k); b.close() }.semanticsOn(k == value), verticalAlignment = Alignment.CenterVertically) { T(t, Modifier.weight(1f), weight = if (k == value) 700 else 400); if (k == value) Symbol("check", 20.dp, F.ac) } } } } } }
@Composable
fun Haken(text: String, on: Boolean, onChange: (Boolean) -> Unit) = Row(Modifier.padding(top = 4.dp).fillMaxWidth().heightIn(min = 44.dp).tap(role = Role.Checkbox) { onChange(!on) }.semantics(true) { toggleableState = if (on) androidx.compose.ui.state.ToggleableState.On else androidx.compose.ui.state.ToggleableState.Off }, Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
  Box(Modifier.size(20.dp).clip(RoundedCornerShape(4.dp)).background(if (on) F.ac else Color.Transparent).border(if (on) 0.dp else 1.5.dp, if (on) Color.Transparent else F.mu, RoundedCornerShape(4.dp)), Alignment.Center) { if (on) Symbol("check", 16.dp, F.acTx) }; T(text, Modifier.weight(1f)) }
/** Datum (JJJJ-MM-TT) mit dem Kalender des Handys */
@Composable
fun Datum(label: String, value: String, onChange: (String) -> Unit) { val ctx = LocalContext.current; val th = thema(); val p = value.split("-").mapNotNull { it.toIntOrNull() }
  Taste(label, if (p.size == 3) "%02d.%02d.%d".format(p[2], p[1], p[0]) else "Wählen", p.size != 3) { val n = java.time.LocalDate.now(); DatePickerDialog(ctx, th, { _, y, m, d -> onChange("%04d-%02d-%02d".format(y, m + 1, d)) }, p.getOrElse(0) { n.year }, p.getOrElse(1) { n.monthValue } - 1, p.getOrElse(2) { n.dayOfMonth }).show() } }
/** Zeit (hh:mm) mit der Uhr des Handys, darf leer sein */
@Composable
fun Zeit(label: String, value: String, onChange: (String) -> Unit) { val ctx = LocalContext.current; val th = thema(); val p = value.split(":").mapNotNull { it.toIntOrNull() }
  Taste(label, value.ifEmpty { "--:--" }, value.isEmpty()) { TimePickerDialog(ctx, th, { _, h, m -> onChange("%02d:%02d".format(h, m)) }, p.getOrElse(0) { 12 }, p.getOrElse(1) { 0 }, true).apply { if (value.isNotEmpty()) setButton(android.content.DialogInterface.BUTTON_NEUTRAL, "Leeren") { _, _ -> onChange("") } }.show() } }
@Composable private fun thema() = if (isSystemInDarkTheme()) android.R.style.Theme_DeviceDefault_Dialog_Alert else android.R.style.Theme_DeviceDefault_Light_Dialog_Alert
/** Textfeld mit Vorschlägen darunter (statt <datalist>), solange man darin schreibt */
@Composable
fun FeldMit(label: String, value: String, all: List<String>, onChange: (String) -> Unit, hint: String = "") { var typed by remember { mutableStateOf<String?>(null) }
  Feld(label, value, { typed = it; onChange(it) }, hint = hint)
  val l = if (typed != value) emptyList() else all.filter { it.contains(value.trim(), true) && it != value }.sortedBy { !it.startsWith(value.trim(), true) }.take(8)
  if (l.isNotEmpty()) Row(Modifier.padding(top = 6.dp).horizontalScroll(rememberScrollState()), Arrangement.spacedBy(6.dp)) { l.forEach { Chip(it) { typed = null; onChange(it) } } } }
@Composable
fun Chip(text: String, on: Boolean = false, onClick: () -> Unit) = Box(Modifier.heightIn(min = 44.dp).clip(Pill).background(if (on) F.ac else F.soft).tap(onClick = onClick).padding(14.dp, 8.dp), Alignment.Center) { T(text, size = 14, weight = 500, color = if (on) F.acTx else F.tx, lines = 1) }
