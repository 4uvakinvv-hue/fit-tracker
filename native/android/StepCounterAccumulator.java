package ru.forma.app;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.NavigableMap;
import java.util.TreeMap;

/**
 * Deterministic ledger for Android TYPE_STEP_COUNTER (cumulative since boot).
 * The event clock is elapsedRealtimeNanos, not the callback's wall-clock date.
 * An interval spanning a day boundary cannot be split from a cumulative count;
 * discard its unknown split rather than assigning yesterday's steps to today.
 * This class has no Android dependency so the exact production algorithm can
 * be exercised with a JVM regression test.
 */
public final class StepCounterAccumulator {
  private static final long NANOS_PER_MILLI = 1_000_000L;
  private static final long CLOCK_TOLERANCE_MS = 120_000L;
  public static final int UNKNOWN_BOOT = -1;

  public long lastCounter=-1L;
  public long lastEventNanos=-1L;
  public long lastReceiptNanos=-1L;
  public long lastEventEpochMs=-1L;
  public int lastBoot=UNKNOWN_BOOT;
  public LocalDate lastDate;
  public String lastZone;
  // Do not attribute a cached event from before the account was bound.
  public long bindingNanos=-1L;
  public int bindingBoot=UNKNOWN_BOOT;
  public final NavigableMap<LocalDate,Integer> totals = new TreeMap<>();

  public void resetBaseline(){
    lastCounter=-1L;lastEventNanos=-1L;lastReceiptNanos=-1L;
    lastEventEpochMs=-1L;lastBoot=UNKNOWN_BOOT;lastDate=null;lastZone=null;
  }

  public void resetForBinding(long receiptNanos,int boot){
    resetBaseline();bindingNanos=receiptNanos;bindingBoot=boot;
  }

  private void add(LocalDate date,long delta){
    if(delta<0L || delta>Integer.MAX_VALUE)return;
    totals.put(date,(int)Math.min(Integer.MAX_VALUE,(long)totals.getOrDefault(date,0)+delta));
  }

  /** Returns true only if a trustworthy, new baseline or interval was accepted. */
  public boolean update(long counter,long eventNanos,long receiptNanos,long wallMs,int boot,ZoneId zone){
    if(counter<0 || eventNanos<=0 || receiptNanos<eventNanos || zone==null)return false;
    if(bindingNanos>=0){
      boolean sameBindingBoot=bindingBoot!=UNKNOWN_BOOT&&boot!=UNKNOWN_BOOT
        ?bindingBoot==boot:receiptNanos>=bindingNanos;
      if(sameBindingBoot&&eventNanos<bindingNanos)return false;
      if(!sameBindingBoot){bindingNanos=-1L;bindingBoot=UNKNOWN_BOOT;}
    }
    long epochMs=wallMs-(receiptNanos-eventNanos)/NANOS_PER_MILLI;
    LocalDate eventDate=Instant.ofEpochMilli(epochMs).atZone(zone).toLocalDate();
    LocalDate receiptDate=Instant.ofEpochMilli(wallMs).atZone(zone).toLocalDate();
    if(eventDate.isAfter(receiptDate))return false;
    boolean prior=lastCounter>=0;
    boolean knownBoot=lastBoot!=UNKNOWN_BOOT&&boot!=UNKNOWN_BOOT;
    boolean reboot=prior&&(knownBoot?lastBoot!=boot:receiptNanos<lastReceiptNanos);
    if(prior&&!reboot){
      // A stale event may have a lower count. Never treat it as a new baseline,
      // otherwise the next event re-adds steps that were counted already.
      if(eventNanos<=lastEventNanos||counter<lastCounter)return false;
      long expectedPreviousEpoch=wallMs-(receiptNanos-lastEventNanos)/NANOS_PER_MILLI;
      boolean clockStable=Math.abs(expectedPreviousEpoch-lastEventEpochMs)<=CLOCK_TOLERANCE_MS;
      boolean sameZone=zone.getId().equals(lastZone);
      if(clockStable&&sameZone&&eventDate.equals(lastDate)){
        // A genuine observation, including an observed zero delta, is data.
        add(eventDate,counter-lastCounter);
      }
    }else if(reboot){
      // A proven reboot starts a new cumulative stream. Count its initial
      // value only if the entire new boot belongs to this calendar day.
      LocalDate bootDate=Instant.ofEpochMilli(wallMs-receiptNanos/NANOS_PER_MILLI).atZone(zone).toLocalDate();
      if(eventDate.equals(bootDate)&&zone.getId().equals(lastZone))add(eventDate,counter);
    }
    // A first read after installing / binding an account has no attributable
    // history. Establish a baseline; don't invent a zero or import another
    // account's steps. Cross-day, timezone or wall-clock jumps do the same.
    lastCounter=counter;
    lastEventNanos=eventNanos;
    lastReceiptNanos=receiptNanos;
    lastEventEpochMs=epochMs;
    lastBoot=boot;
    lastDate=eventDate;
    lastZone=zone.getId();
    totals.headMap(receiptDate.minusDays(366),false).clear();
    return true;
  }
}
