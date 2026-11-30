package ru.forma.recompot;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONObject;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Locale;

public final class BoardWidget extends AppWidgetProvider {
    private static final String PREFS = "widget_cache";
    public static final String TAB = "section";
    private static final int[] NEWS = {R.id.news_0, R.id.news_1, R.id.news_2};
    private static final int[] NAMES = {R.id.news_name_0, R.id.news_name_1, R.id.news_name_2};
    private static final int[] WEIGHTS = {R.id.news_weight_0, R.id.news_weight_1, R.id.news_weight_2};
    private static final int[] EVENTS = {R.id.news_event_0, R.id.news_event_1, R.id.news_event_2};
    private static final int[] COMMENTS = {R.id.news_copy_0, R.id.news_copy_1, R.id.news_copy_2};
    private static final int[] PROGRESS = {R.id.news_progress_0, R.id.news_progress_1, R.id.news_progress_2};
    private static final int[] AVATARS = {R.id.avatar_0, R.id.avatar_1, R.id.avatar_2};
    private static final int[] INITIALS = {R.id.avatar_letter_0, R.id.avatar_letter_1, R.id.avatar_letter_2};
    private static final int[] PORTRAITS = {R.drawable.member_0,R.drawable.member_1,R.drawable.member_2,
        R.drawable.member_3,R.drawable.member_4,R.drawable.member_5,R.drawable.member_6,R.drawable.member_7,R.drawable.member_8};

    static synchronized void store(Context context, String payload) {
        String previous = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("payload", "");
        if (payload.equals(previous)) return;
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("payload", payload).apply();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, BoardWidget.class));
        for (int id : ids) render(context, manager, id);
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) render(context, manager, id);
        RefreshJob.ensure(context);
    }

    @Override public void onDisabled(Context context) { RefreshJob.cancel(context); }

    @Override public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        render(context, manager, id);
    }

    private static void render(Context context, AppWidgetManager manager, int id) {
        String pkg = context.getPackageName();
        RemoteViews list = new RemoteViews(pkg, R.layout.widget);
        RemoteViews.RemoteCollectionItems.Builder items = new RemoteViews.RemoteCollectionItems.Builder()
            .setHasStableIds(true).setViewTypeCount(8);
        JSONObject payload;
        try {
            payload = new JSONObject(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getString("payload", "{}"));
        } catch (Exception ignored) {
            payload = new JSONObject();
        }
        JSONObject model = payload.optJSONObject("model");
        if (model != null) {
            boolean stale = isStale(payload);
            RemoteViews header = new RemoteViews(pkg, R.layout.widget_header);
            header.setTextViewText(R.id.hero_sub, model.optString("subtitle") + (stale ? " · данные устарели" : ""));
            link(header, R.id.widget_header, "today");
            items.addItem(8, header);
            items.addItem(2, coach(pkg, model));
            items.addItem(1, hero(pkg, model));
            RemoteViews top = new RemoteViews(pkg, R.layout.widget_nav_one);
            link(top, R.id.nav_group, "group");
            link(top, R.id.nav_day, "day");
            RemoteViews bottom = new RemoteViews(pkg, R.layout.widget_nav_two);
            link(bottom, R.id.nav_stats, "stats");
            link(bottom, R.id.nav_chat, "curator");

            Double kcal = model.isNull("kcal") ? null : model.optDouble("kcal");
            String title = kcal == null ? "Калораж ждёт согласования" :
                "Сегодня: " + number(kcal) + " ккал · БЖУ " + model.optString("macros");
            JSONObject actual = model.optJSONObject("actual");
            if (actual != null) title += "\nФакт: " + number(actual.optDouble("kcal")) + " ккал · " + number(actual.optDouble("steps")) + " шагов";
            long refreshed=payload.optLong("refreshedAt");
            String updated=refreshed>0?"Обновлено "+java.time.format.DateTimeFormatter.ofPattern("dd.MM HH:mm")
                .withZone(java.time.ZoneId.of("Europe/Moscow")).format(java.time.Instant.ofEpochMilli(refreshed)):"";
            items.addItem(6, plan(pkg, title, updated, "day"));
            items.addItem(5, news(pkg, model.optJSONArray("group"), model.optJSONArray("groupPreview")));
            items.addItem(3, top);
            items.addItem(4, bottom);
        } else {
            items.addItem(7, plan(pkg, "FORMA 100%", "Откройте FORMA 100% и войдите в аккаунт.", "today"));
        }
        list.setRemoteAdapter(R.id.rows, items.build());
        Intent open = new Intent(context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        list.setPendingIntentTemplate(R.id.rows,
            PendingIntent.getActivity(context, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE));
        manager.updateAppWidget(id, list);
    }

    private static boolean isStale(JSONObject payload) {
        try {
            return (payload.optLong("refreshedAt",0)>0 && System.currentTimeMillis()-payload.optLong("refreshedAt",0)>7200000L) || !LocalDate.now(ZoneId.of(payload.optString("zone", "Europe/Moscow"))).toString()
                .equals(payload.optString("date"));
        } catch (Exception ignored) {
            return true;
        }
    }

    private static RemoteViews hero(String pkg, JSONObject model) {
        RemoteViews view = new RemoteViews(pkg, R.layout.widget_hero);

        JSONObject progress = model.optJSONObject("progress");
        if (progress == null) progress = new JSONObject();
        double current = progress.optDouble("current");
        double loss = progress.optDouble("lost");
        double currentAt = progress.optDouble("currentAt");
        boolean known = Double.isFinite(currentAt);
        view.setTextViewText(R.id.current, Double.isFinite(current) ? number(current) + " кг" : "—");
        view.setTextColor(R.id.loss, loss < 0 ? 0xff9B4938 : 0xff386B47);
        view.setTextViewText(R.id.loss, !Double.isFinite(loss) ? "" :
            (loss < 0 ? "От старта +" : "Снижено ") + number(Math.abs(loss)) + " кг" + (progress.has("currentDate") ? " · вес от " + progress.optString("currentDate") : ""));
        view.setViewVisibility(R.id.scale, known ? View.VISIBLE : View.GONE);
        view.setViewVisibility(R.id.goal_labels, known ? View.VISIBLE : View.GONE);
        double percent = progress.optDouble("percent");
        view.setViewVisibility(R.id.percent, Double.isFinite(percent) ? View.VISIBLE : View.GONE);
        view.setTextViewText(R.id.percent, "◔ " + number(percent) + "%");
        if (known) {
            view.setImageViewBitmap(R.id.scale, scale(currentAt, progress.optDouble("interimAt"), loss < 0));
            view.setContentDescription(R.id.scale, "Текущая отметка " + number(current) + " кг");
            view.setTextViewText(R.id.start, number(progress.optDouble("start")) + " кг\nСтарт");
            view.setTextViewText(R.id.interim, number(progress.optDouble("interim")) + " кг\nПромежуточная цель");
            view.setTextViewText(R.id.final_goal, number(progress.optDouble("final")) + " кг\nФинальная цель");
        }
        double remaining = progress.optDouble("remaining");
        boolean finalGoal = progress.optDouble("active") == progress.optDouble("final");
        view.setTextViewText(R.id.goal_note, !Double.isFinite(remaining) ? "Добавьте утренний вес, чтобы увидеть прогресс." :
            remaining == 0 ? "Финальная цель достигнута." :
            "До " + (finalGoal ? "финальной" : "промежуточной") + " цели осталось " + number(remaining) + " кг");
        link(view, R.id.hero_root, "stats");
        return view;
    }

    private static Bitmap scale(double actual, double target, boolean away) {
        Bitmap bitmap = Bitmap.createBitmap(540, 30, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        float start = 12, end = 528, y = 15;
        float current = start + (end - start) * (float) actual;
        float interim = start + (end - start) * (float) target;
        paint.setStrokeWidth(7);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setColor(0xffC7D9CA);
        canvas.drawLine(start, y, end, y, paint);
        paint.setShader(new LinearGradient(start, y, end, y, 0xff6BA47A, 0xffA8D8C4, Shader.TileMode.CLAMP));
        canvas.drawLine(start, y, current, y, paint);
        paint.setShader(null);
        paint.setColor(0xffA8D8C4);
        canvas.drawCircle(start, y, 7, paint);
        canvas.drawCircle(end, y, 7, paint);
        paint.setColor(0xff6BA47A);
        canvas.drawCircle(interim, y, 9, paint);
        paint.setColor(0xffF3F7F2);
        canvas.drawCircle(interim, y, 5, paint);
        paint.setColor(Color.WHITE);
        canvas.drawCircle(current, y, 10, paint);
        paint.setColor(away ? 0xffE07A5F : 0xff386B47);
        canvas.drawCircle(current, y, 7, paint);
        return bitmap;
    }

    private static RemoteViews coach(String pkg, JSONObject model) {
        RemoteViews view = new RemoteViews(pkg, R.layout.widget_coach);
        view.setTextViewText(R.id.coach_stamp, model.optString("stamp"));
        view.setTextViewText(R.id.coach_copy, model.optString("brief"));
        JSONArray promises = model.optJSONArray("promises");
        StringBuilder chips = new StringBuilder();
        if (promises != null) for (int i = 0; i < promises.length(); i++) {
            if (chips.length() != 0) chips.append(" · ");
            chips.append(promises.optString(i));
        }
        view.setViewVisibility(R.id.coach_promises, chips.length() > 0 ? View.VISIBLE : View.GONE);
        view.setTextViewText(R.id.coach_promises, "Договорённости\n" + chips);
        link(view, R.id.coach_root, "curator");
        return view;
    }

    private static RemoteViews news(String pkg, JSONArray group, JSONArray previewGroup) {
        RemoteViews view = new RemoteViews(pkg, R.layout.widget_news);
        boolean preview = group == null || group.length() == 0;
        if (preview) group = previewGroup;
        boolean empty = group == null || group.length() == 0;
        view.setViewVisibility(R.id.news_members, empty ? View.GONE : View.VISIBLE);
        view.setViewVisibility(R.id.news_empty, preview ? View.VISIBLE : View.GONE);
        view.setTextViewText(R.id.news_empty, "Первые события после завершения дня.");
        for (int i = 0; i < NEWS.length && !empty; i++) {
            JSONObject person = group.optJSONObject(i);
            view.setViewVisibility(NEWS[i], person == null ? View.GONE : View.VISIBLE);
            if (person == null) continue;
            int id = person.optInt("id", -1);
            view.setTextViewText(NAMES[i], person.optString("name") + " ›");
            view.setViewVisibility(WEIGHTS[i], preview ? View.GONE : View.VISIBLE);
            view.setViewVisibility(PROGRESS[i], preview ? View.GONE : View.VISIBLE);
            view.setViewVisibility(EVENTS[i], preview ? View.GONE : View.VISIBLE);
            view.setViewVisibility(COMMENTS[i], preview ? View.GONE : View.VISIBLE);
            double loss = person.optDouble("loss", 0);
            view.setTextViewText(WEIGHTS[i], number(person.optDouble("weight")) + " кг · " +
                (loss == 0 ? "0" : loss > 0 ? "↓ " + number(loss) : "↑ " + number(-loss)));
            view.setTextColor(WEIGHTS[i], loss < 0 ? 0xff9B4938 : 0xff386B47);
            view.setProgressBar(PROGRESS[i],100,person.optInt("progress"),false);
            view.setTextViewText(EVENTS[i], person.optString("event"));
            view.setTextViewText(COMMENTS[i], person.optString("coach"));
            boolean portrait = id >= 0 && id < PORTRAITS.length;
            view.setViewVisibility(AVATARS[i], portrait ? View.VISIBLE : View.GONE);
            view.setViewVisibility(INITIALS[i], portrait ? View.GONE : View.VISIBLE);
            if (portrait) view.setImageViewResource(AVATARS[i], PORTRAITS[id]);
            else {
                String name = person.optString("name");
                view.setTextViewText(INITIALS[i], name.isEmpty() ? "?" : name.substring(0,1));
            }
            link(view, NEWS[i], id < 0 ? "group" : "member-" + id);
        }
        return view;
    }

    private static RemoteViews plan(String pkg, String title, String checkpoint, String section) {
        RemoteViews view = new RemoteViews(pkg, R.layout.widget_plan);
        view.setTextViewText(R.id.plan_title, title + "  ›");
        view.setTextViewText(R.id.plan_checkpoint, checkpoint);
        link(view, R.id.plan_root, section);
        return view;
    }

    private static String number(double value) {
        return Double.isFinite(value) ? new DecimalFormat("0.#", DecimalFormatSymbols.getInstance(Locale.forLanguageTag("ru")))
            .format(value) : "—";
    }

    private static void link(RemoteViews view, int id, String tab) {
        view.setOnClickFillInIntent(id, new Intent().putExtra(TAB, tab));
    }
}
