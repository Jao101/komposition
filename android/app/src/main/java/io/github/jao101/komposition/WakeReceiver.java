package io.github.jao101.komposition;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Weckt die Live-Mitteilung: 30 Min. vor der Abfahrt (Wecker), nach einem Neustart und nach einem Update. */
public class WakeReceiver extends BroadcastReceiver {
  @Override public void onReceive(Context c, Intent i) { LiveService.kick(c); ReiseWidget.Companion.kick(c); }
}
