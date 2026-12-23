package ru.forma.app;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

public final class StepCounterAccumulatorTest {
  private static final ZoneId UTC=ZoneId.of("UTC");
  private static final long BOOT=at("2026-01-01T10:00:00Z");
  private static long at(String time){return Instant.parse(time).toEpochMilli();}
  private static LocalDate d(String date){return LocalDate.parse(date);}
  private static void eq(Object expected,Object actual,String message){
    if(expected==null?actual!=null:!expected.equals(actual))
      throw new AssertionError(message+": expected "+expected+", got "+actual);
  }
  private static boolean event(StepCounterAccumulator a,long raw,String event,String received,long bootEpoch,int bootId){
    long eventMs=at(event),receiptMs=at(received);
    return a.update(raw,(eventMs-bootEpoch)*1_000_000L,(receiptMs-bootEpoch)*1_000_000L,receiptMs,bootId,UTC);
  }
  private static boolean event(StepCounterAccumulator a,long raw,String event,String received){
    return event(a,raw,event,received,BOOT,10);
  }
  private static void event(StepCounterAccumulator a,long raw,String event){
    event(a,raw,event,event);
  }

  public static void main(String[] args){
    StepCounterAccumulator sameDay=new StepCounterAccumulator();
    event(sameDay,10_000,"2026-01-02T09:00:00Z");
    eq(null,sameDay.totals.get(d("2026-01-02")),"first baseline is not zero");
    event(sameDay,16_000,"2026-01-02T18:00:00Z");
    eq(6000,sameDay.totals.get(d("2026-01-02")),"same-day total");
    eq(false,event(sameDay,16_000,"2026-01-02T18:00:00Z","2026-01-02T18:01:00Z"),"foreground/worker duplicate");
    eq(false,event(sameDay,10_100,"2026-01-02T09:01:00Z","2026-01-02T18:02:00Z"),"delayed older lower raw");
    eq(false,event(sameDay,15_999,"2026-01-02T18:03:00Z","2026-01-02T18:04:00Z"),"lower raw with newer timestamp on same boot");
    event(sameDay,16_200,"2026-01-02T18:10:00Z");
    eq(6200,sameDay.totals.get(d("2026-01-02")),"no replay inflation after stale lower sample");

    StepCounterAccumulator midnight=new StepCounterAccumulator();
    event(midnight,20_000,"2026-01-02T20:00:00Z");
    event(midnight,22_000,"2026-01-02T23:55:00Z","2026-01-03T00:01:00Z");
    eq(2000,midnight.totals.get(d("2026-01-02")),"last prior-day event belongs to prior day");
    eq(null,midnight.totals.get(d("2026-01-03")),"cached old event is not today's zero");
    event(midnight,23_000,"2026-01-03T00:10:00Z");
    eq(null,midnight.totals.get(d("2026-01-03")),"unknown midnight split is not allocated");
    event(midnight,23_010,"2026-01-03T00:15:00Z");
    eq(10,midnight.totals.get(d("2026-01-03")),"only known new-day interval");
    event(midnight,60_000,"2026-01-06T09:00:00Z");
    event(midnight,60_020,"2026-01-06T09:10:00Z");
    eq(null,midnight.totals.get(d("2026-01-04")),"no invented skipped day");
    eq(null,midnight.totals.get(d("2026-01-05")),"no invented skipped day");
    eq(20,midnight.totals.get(d("2026-01-06")),"multi-day gap cannot inflate today");
    eq(10,midnight.totals.get(d("2026-01-03")),"retained local history for offline sync");

    StepCounterAccumulator reboot=new StepCounterAccumulator();
    event(reboot,1000,"2026-01-02T08:00:00Z");
    event(reboot,2000,"2026-01-02T09:00:00Z");
    long newBoot=at("2026-01-02T10:00:00Z");
    event(reboot,50,"2026-01-02T10:10:00Z","2026-01-02T10:11:00Z",newBoot,11);
    event(reboot,60,"2026-01-02T10:20:00Z","2026-01-02T10:20:00Z",newBoot,11);
    eq(1060,reboot.totals.get(d("2026-01-02")),"verified same-day reboot preserves and advances previous total");
    long nextBoot=at("2026-01-02T23:00:00Z");
    event(reboot,1000,"2026-01-03T00:10:00Z","2026-01-03T00:11:00Z",nextBoot,12);
    eq(null,reboot.totals.get(d("2026-01-03")),"boot spanning midnight cannot allocate raw to new day");

    StepCounterAccumulator zero=new StepCounterAccumulator();
    event(zero,42,"2026-01-02T10:00:00Z");
    event(zero,42,"2026-01-02T10:01:00Z");
    eq(0,zero.totals.get(d("2026-01-02")),"explicit fresh zero delta");

    StepCounterAccumulator switched=new StepCounterAccumulator();
    long bindMs=at("2026-01-02T10:00:00Z");
    switched.resetForBinding((bindMs-BOOT)*1_000_000L,10);
    eq(false,event(switched,4000,"2026-01-02T09:50:00Z","2026-01-02T10:01:00Z"),"cached pre-account event ignored");
    event(switched,5000,"2026-01-02T10:02:00Z");
    event(switched,5010,"2026-01-02T10:03:00Z");
    eq(10,switched.totals.get(d("2026-01-02")),"only intervals after account binding counted");
    switched.resetForBinding((at("2026-01-02T11:00:00Z")-BOOT)*1_000_000L,10);
    event(switched,6000,"2026-01-02T11:01:00Z");
    event(switched,6020,"2026-01-02T11:02:00Z");
    eq(30,switched.totals.get(d("2026-01-02")),"returning account retains old attributed totals, not other account delta");

    StepCounterAccumulator clock=new StepCounterAccumulator();
    event(clock,100,"2026-01-02T10:00:00Z");
    long realReceipt=at("2026-01-02T10:01:00Z");
    long nanos=(realReceipt-BOOT)*1_000_000L;
    clock.update(200,nanos,nanos,realReceipt+3_600_000L,10,UTC);
    eq(null,clock.totals.get(d("2026-01-02")),"manual wall-clock change rebaselines");
    clock.update(300,nanos+1_000_000_000L,nanos+1_000_000_000L,realReceipt+3_601_000L,10,ZoneId.of("Europe/Moscow"));
    eq(null,clock.totals.get(d("2026-01-02")),"timezone change rebaselines");

    System.out.println("Native accumulator regressions passed");
  }
}
