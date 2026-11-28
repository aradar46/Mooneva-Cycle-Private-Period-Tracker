package com.mooneva.app.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;

import com.mooneva.app.MainActivity;
import com.mooneva.app.R;

/**
 * Cycle Bar Widget Provider
 *
 * Displays the current cycle day, progress bar, and status text.
 * Supports discrete mode for privacy.
 */
public class CycleBarWidgetProvider extends AppWidgetProvider {

    public static final String PREFS_NAME = "mooneva_widget_prefs";
    public static final String KEY_CYCLE_DAY = "cycle_day";
    public static final String KEY_CYCLE_LENGTH = "cycle_length";
    public static final String KEY_DAYS_UNTIL_PERIOD = "days_until_period";
    public static final String KEY_DAYS_UNTIL_OVULATION = "days_until_ovulation";
    public static final String KEY_DISCRETE_MODE = "discrete_mode";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateWidget(context, appWidgetManager, appWidgetId);
        }
    }

    private void updateWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);

        int cycleDay = prefs.getInt(KEY_CYCLE_DAY, 1);
        int cycleLength = prefs.getInt(KEY_CYCLE_LENGTH, 28);
        int daysUntilPeriod = prefs.getInt(KEY_DAYS_UNTIL_PERIOD, -1);
        boolean discreteMode = prefs.getBoolean(KEY_DISCRETE_MODE, false);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.cycle_bar_widget);

        // Set cycle day text
        // cycleDay < 1 means unknown (stale, paused, no data): show "--", like ovulation.
        boolean dayKnown = cycleDay >= 1;
        String dayLabel = dayKnown ? String.valueOf(cycleDay) : "--";
        String cycleDayText = discreteMode
                ? dayLabel + " / " + cycleLength
                : "Day " + dayLabel;
        views.setTextViewText(R.id.cycle_day_text, cycleDayText);

        // Set status text for Period (P) and Ovulation (O)
        String pText;
        String oText;

        if (discreteMode) {
            // Discrete mode: show generic text without period/ovulation labels
            // daysUntilPeriod: -1 = no forecast (stale, paused, no data), 0 = due today or overdue.
            if (daysUntilPeriod < 0) {
                pText = "--";
            } else {
                pText = (daysUntilPeriod == 0) ? "Task due" : (daysUntilPeriod + " days");
            }
            oText = "";
        } else {
            // P: Next Period
            if (daysUntilPeriod < 0) {
                pText = "P: --";
            } else if (daysUntilPeriod == 0) {
                pText = "P: Due";
            } else if (daysUntilPeriod == 1) {
                pText = "P: 1 day";
            } else {
                pText = "P: " + daysUntilPeriod + " days";
            }

            // O: Next Ovulation
            // Retrieve daysUntilOvulation from prefs
            int daysUntilOvulation = prefs.getInt(KEY_DAYS_UNTIL_OVULATION, -1);

            if (daysUntilOvulation < 0) {
                oText = "O: --";
            } else if (daysUntilOvulation == 0) {
                oText = "O: Today";
            } else if (daysUntilOvulation == 1) {
                oText = "O: 1 day";
            } else {
                oText = "O: " + daysUntilOvulation + " days";
            }
        }

        views.setTextViewText(R.id.status_text_p, pText);
        views.setTextViewText(R.id.status_text_o, oText);

        // Set progress bar value (0-100)
        int progress = dayKnown ? (int) Math.round((double) cycleDay / cycleLength * 100) : 0;
        progress = Math.max(0, Math.min(100, progress)); // Clamp to 0-100
        views.setProgressBar(R.id.progress_bar, 100, progress, false);

        // Set click intent to open the app
        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
                context,
                appWidgetId,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.widget_container, pendingIntent);

        // Update the widget
        appWidgetManager.updateAppWidget(appWidgetId, views);
    }
}
