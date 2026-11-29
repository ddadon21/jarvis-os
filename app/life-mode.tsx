"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import fl from "./floating.module.css";
import { ArrowRight, ArrowUpRight, Check, Focus, Minimize2, Plus, X } from "lucide-react";
import { DAY_BLOCKS, emptyLifePlan, LIFE_PLAN_KEY, LifeDay, LifePlan, loadLifePlan, localDay, newLifeDay, REFLECTIONS, reflectionIndex } from "../lib/life-plan";
import { Mission, MissionIdea, MISSIONS, Pillar, PILLARS, PLACES, LocalPlace, recentDays, weeklyPillarDays } from "../lib/life-missions";
import SceneDeck from "./scene-deck";
import JarvisOverlay from "./jarvis-overlay";
import AskJarvis from "./ask-jarvis";
import DomainGoals from "./domain-goals";
import s from "./life-mode.module.css";

type Sheet = "areas" | "reset" | "add" | "focus" | null;
const AREAS = ["Los Angeles", "Malibu", "Georgia", "All areas"] as const;
const KINDS = ["All types", "Dining", "Outdoors", "Tourist", "Local", "Beaches", "Music", "Clubs"];
const pillarLabel = (id: Pillar) => PILLARS.find((p) => p.id === id)?.label ?? id.toUpperCase();
const pad2 = (n: number) => String(n).padStart(2, "0");
/** Focus mode, its pill and notices sit above every control in the room (HUD, dock, mini office). */
const toBody = (node: ReactNode) => (typeof document === "undefined" ? null : createPortal(<div className={fl.palette}>{node}</div>, document.body));

/**
 * LIFE mode of the JARVIS environment. Same room as Home and Trading; four scenes
 * (Today, Build, Explore, Review). Everything reads and writes the same saved Life plan
 * as before (local cache, synced to JARVIS Cloud by the cloud bridge).
 */
export default function LifeMode() {
  const [plan, setPlan] = useState<LifePlan>(emptyLifePlan);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [pillar, setPillar] = useState<Pillar>("empire");
  const [available, setAvailable] = useState(60);
  const [trigger, setTrigger] = useState("Scrolling");
  const [notice, setNotice] = useState("");
  const [removed, setRemoved] = useState<Mission | null>(null);
  const [editOrders, setEditOrders] = useState(false);
  const [custom, setCustom] = useState("");
  const [customMinutes, setCustomMinutes] = useState(25);
  const [outing, setOuting] = useState<LocalPlace | null>(null);
  const [outingDate, setOutingDate] = useState("");
  const [outingTime, setOutingTime] = useState("");
  const [kind, setKind] = useState("All types");
  const [showAllPlaces, setShowAllPlaces] = useState(false);
  const [focusTitle, setFocusTitle] = useState("");
  const [focusLength, setFocusLength] = useState(25);
  const [quickLength, setQuickLength] = useState(25);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [focusMinimized, setFocusMinimized] = useState(false);
  const goRef = useRef<((index: number) => void) | null>(null);

  useEffect(() => {
    const refresh = () => {
      try { setPlan(loadLifePlan()); setError(""); setReady(true); }
      catch { setError("Could not load your saved Life history. Reload before editing; your history has not been replaced."); setReady(false); }
      setNow(Date.now());
    };
    refresh();
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    const sync = (event: StorageEvent) => { if (event.key === LIFE_PLAN_KEY || event.key === null) refresh(); };
    window.addEventListener("storage", sync);
    window.addEventListener("focus", refresh);
    window.addEventListener("jarvis-life-updated", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("storage", sync); window.removeEventListener("focus", refresh); window.removeEventListener("jarvis-life-updated", refresh); };
  }, []);

  useEffect(() => {
    if (!notice || removed) return;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice, removed]);

  function update(change: (current: LifePlan) => LifePlan) {
    try {
      const next = change(loadLifePlan());
      window.localStorage.setItem(LIFE_PLAN_KEY, JSON.stringify(next));
      setPlan(next);
      setError("");
      window.dispatchEvent(new Event("jarvis-life-updated"));
      return true;
    } catch {
      setError("Could not save this change. Check browser storage and try again; your previous history is kept.");
      return false;
    }
  }
  function changeDay(change: (day: LifeDay) => LifeDay) {
    const key = localDay();
    return update((current) => ({ ...current, days: { ...current.days, [key]: change(current.days[key] || newLifeDay()) } }));
  }

  const date = now ? localDay(new Date(now)) : "";
  const day = plan.days[date] || newLifeDay();
  const quote = REFLECTIONS[day.intelligenceIndex ?? (reflectionIndex(date) % REFLECTIONS.length)];
  const todayMissions = plan.missions.filter((m) => m.date === date).sort((a, b) => Number(a.done) - Number(b.done) || a.time.localeCompare(b.time));
  const upcoming = plan.missions.filter((m) => m.date > date).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const overdue = plan.missions.filter((m) => m.date < date && !m.done);
  const week = useMemo(() => recentDays(date || localDay()), [date]);
  const weekDone = plan.missions.filter((m) => m.done && week.includes(m.completedOn || m.date));
  const coverage = new Set(weekDone.map((m) => m.pillar)).size;
  const nextPriority = day.priorities.find((p) => !p.done);
  const nextMission = todayMissions.find((m) => !m.done);
  const nextTitle = nextMission?.title || nextPriority?.title || "Choose your next mission or take planned rest.";
  const remaining = plan.session ? Math.max(0, Math.ceil((plan.session.endsAt - now) / 1000)) : 0;
  const selected = PILLARS.find((p) => p.id === pillar)!;
  const suggested = MISSIONS.filter((m) => m.pillar === pillar && m.minutes <= available);
  const pillarDays = PILLARS.map((p) => ({ ...p, count: date ? weeklyPillarDays(plan.missions, date, p.id) : 0 }));
  const neglected = pillarDays.filter((p) => p.count === 0);
  const moved = pillarDays.filter((p) => p.count > 0);
  const completedRecent = [...plan.missions].filter((m) => m.done).sort((a, b) => (b.completedOn || b.date).localeCompare(a.completedOn || a.date)).slice(0, 5);
  const weekFocus = week.reduce((sum, key) => sum + (plan.days[key]?.focusMinutes ?? 0), 0);
  const weekPriorities = week.reduce((acc, key) => { const d = plan.days[key]; if (d) { acc.done += d.priorities.filter((p) => p.done).length; acc.total += d.priorities.length; } return acc; }, { done: 0, total: 0 });
  const places = PLACES.filter((p) => (plan.area === "All areas" || p.area === plan.area) && (kind === "All types" || p.kind === kind));

  useEffect(() => {
    if (!ready || !date || day.intelligenceIndex !== undefined) return;
    changeDay((d) => ({ ...d, intelligenceIndex: reflectionIndex(date) % REFLECTIONS.length }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, date, day.intelligenceIndex]);

  useEffect(() => { if (!plan.session) setFocusMinimized(false); }, [plan.session]);

  function addMission(idea: MissionIdea, dateToUse = localDay(), time = "", sourceId = idea.id) {
    let duplicate = false;
    const mission: Mission = { id: crypto.randomUUID(), sourceId, pillar: idea.pillar, title: idea.title, detail: idea.detail, minutes: idea.minutes, date: dateToUse, time, done: false, evidence: "" };
    const ok = update((current) => {
      if (current.missions.some((m) => m.sourceId === sourceId && m.date === dateToUse)) { duplicate = true; return current; }
      return { ...current, missions: [...current.missions, mission] };
    });
    if (ok) setNotice(duplicate ? "Already on that day’s plan." : `Added: ${idea.title} · ${dateToUse}${time ? " at " + time : ""}`);
    return ok;
  }
  function patchMission(id: string, patch: Partial<Mission>) {
    return update((current) => ({ ...current, missions: current.missions.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
  }
  function startFocus(title: string, duration: number) {
    const minutes = Math.max(1, Math.min(1440, Math.round(Number.isFinite(duration) ? duration : 25)));
    let occupied = false;
    const ok = update((current) => {
      if (current.session) { occupied = true; return current; }
      return { ...current, session: { title, minutes, endsAt: Date.now() + minutes * 60_000, day: localDay() } };
    });
    if (ok) { setNotice(occupied ? "Finish or cancel the current block first." : "Focus started. One task. Phone out of reach."); setFocusMinimized(false); setSheet(null); }
  }
  function endFocus(record: boolean) {
    const ok = update((current) => {
      const session = current.session;
      if (!session || (record && session.endsAt > Date.now())) return current;
      const target = current.days[session.day] || newLifeDay();
      return { ...current, session: null, days: record ? { ...current.days, [session.day]: { ...target, focusMinutes: target.focusMinutes + session.minutes } } : current.days };
    });
    if (ok) setNotice(record ? "Focused time recorded. Mark your mission complete when its result is finished." : "Timer cancelled. Choose your next step.");
  }
  function removeMission(m: Mission) {
    if (update((current) => ({ ...current, missions: current.missions.filter((item) => item.id !== m.id) }))) {
      setRemoved(m);
      setNotice("Mission removed.");
    }
  }

  function missionLine(m: Mission, showDate = false) {
    const open = expanded === m.id;
    return (
      <div className={`${s.mission} ${m.done ? s.missionDone : ""}`} key={m.id}>
        <div className={s.missionRow}>
          <button type="button" className={s.box} aria-label={`${m.done ? "Undo" : "Complete"} ${m.title}`} aria-pressed={m.done} onClick={() => patchMission(m.id, { done: !m.done, completedOn: m.done ? undefined : localDay() })}>
            {m.done ? <Check size={12} /> : null}
          </button>
          <button type="button" className={s.missionTitle} aria-expanded={open} onClick={() => setExpanded(open ? null : m.id)}>
            <strong>{m.title}</strong>
            <span>{pillarLabel(m.pillar)}{showDate ? ` · ${m.date}` : ""} · {m.time || "FLEXIBLE"} · {m.minutes} MIN</span>
          </button>
          {!m.done ? (
            <button type="button" className={s.iconLink} aria-label={`Focus on ${m.title}`} title="Engage focus" disabled={!!plan.session} onClick={() => startFocus(m.title, m.minutes)}>
              <Focus size={15} />
            </button>
          ) : null}
        </div>
        {open ? (
          <div className={s.missionDetail}>
            <p>{m.detail}</p>
            <label>RESULT / WHAT I LEARNED<textarea rows={2} maxLength={1000} value={m.evidence} onChange={(e) => patchMission(m.id, { evidence: e.target.value })} /></label>
            <div className={s.fieldRow}>
              <label>DATE<input type="date" value={m.date} onChange={(e) => { if (e.target.value) patchMission(m.id, { date: e.target.value }); }} /></label>
              <label>TIME<input type="time" value={m.time} onChange={(e) => patchMission(m.id, { time: e.target.value })} /></label>
              <button type="button" className={s.textLink} onClick={() => removeMission(m)}>REMOVE</button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  if (!ready) {
    return <div className={s.loading}>{error || "Loading your saved plan…"}</div>;
  }

  /* ───────────── SCENE 1 · TODAY ───────────── */
  const today = (
    <div className={s.today}>
      <div className={s.todayMain}>
        <header className={s.identity}>
          <span className={s.kicker}>LIFE</span>
          <h1>DON</h1>
          <p>Build your empire.<br />Develop the man.<br />Keep God first.</p>
        </header>

        <section className={s.orders} aria-label="Daily orders">
          <div className={s.head}>
            <h2>DAILY ORDERS</h2>
            <div className={s.headActions}>
              <button type="button" className={s.textLink} disabled={day.priorities.length >= 20} onClick={() => changeDay((d) => ({ ...d, priorities: [...d.priorities, { title: "New daily order", done: false }] }))}><Plus size={11} /> ADD</button>
              <button type="button" className={s.textLink} onClick={() => setEditOrders(!editOrders)}>{editOrders ? "DONE" : "EDIT"}</button>
            </div>
          </div>
          <ol className={s.orderList}>
            {day.priorities.map((p, i) => (
              <li key={i} className={p.done ? s.orderDone : ""}>
                <span className={s.num}>{pad2(i + 1)}</span>
                <label className={s.box} aria-label={`Complete order ${i + 1}`}>
                  <input type="checkbox" checked={p.done} onChange={() => changeDay((d) => ({ ...d, priorities: d.priorities.map((item, n) => (n === i ? { ...item, done: !item.done } : item)) }))} />
                  {p.done ? <Check size={12} /> : null}
                </label>
                {editOrders ? (
                  <>
                    <input className={s.orderInput} aria-label={`Order ${i + 1}`} maxLength={180} value={p.title} onChange={(e) => { const title = e.target.value; changeDay((d) => ({ ...d, priorities: d.priorities.map((item, n) => (n === i ? { ...item, title } : item)) })); }} />
                    {day.priorities.length > 1 ? <button type="button" className={s.iconLink} aria-label={`Remove order ${i + 1}`} onClick={() => changeDay((d) => ({ ...d, priorities: d.priorities.filter((_, n) => n !== i) }))}><X size={13} /></button> : null}
                  </>
                ) : <p>{p.title}</p>}
              </li>
            ))}
          </ol>
        </section>

        <section className={s.next} aria-label="Next move">
          <span className={s.kicker}>NEXT MOVE</span>
          <strong>{nextTitle}</strong>
          <div className={s.nextActions}>
            <button type="button" className={s.engage} disabled={!!plan.session || (!nextMission && !nextPriority)} onClick={() => startFocus(nextTitle, nextMission?.minutes || quickLength)}>
              ENGAGE FOCUS <ArrowUpRight size={13} />
            </button>
            {!nextMission ? (
              <label className={s.lengthPick}>
                <select aria-label="Focus length" value={quickLength} onChange={(e) => setQuickLength(Number(e.target.value))}>
                  {[15, 25, 45, 60, 90].map((m) => <option key={m} value={m}>{m} MIN</option>)}
                </select>
              </label>
            ) : <span className={s.meta}>{nextMission.minutes} MIN</span>}
            <button type="button" className={s.textLink} disabled={!!plan.session} onClick={() => { setFocusTitle(""); setSheet("focus"); }}>OTHER OBJECTIVE</button>
          </div>
        </section>
      </div>

      <aside className={s.todaySide}>
        <dl className={s.telemetry}>
          <div><dt>PRIORITIES</dt><dd>{day.priorities.filter((p) => p.done).length}<small> / {day.priorities.length}</small></dd></div>
          <div><dt>FOCUS</dt><dd>{day.focusMinutes}<small> MIN</small></dd></div>
          <div><dt>MISSIONS</dt><dd>{weekDone.length}<small> / 7D</small></dd></div>
          <div><dt>AREAS</dt><dd>{coverage}<small> / 8</small></dd></div>
        </dl>

        <section className={s.insight} aria-label="Daily intelligence">
          <span className={s.kicker}>JARVIS INSIGHT</span>
          <blockquote>“{quote[0]}”</blockquote>
          <span className={s.kicker}>PUT IT INTO PRACTICE</span>
          <p>{quote[1]}</p>
          <span className={s.read}>READ / {quote[2]}</span>
        </section>

        <div className={s.quietLinks}>
          <button type="button" className={s.textLink} onClick={() => setSheet("areas")}>LIFE AREAS <ArrowRight size={11} /></button>
          <button type="button" className={s.textLink} onClick={() => setSheet("reset")}>RESET <ArrowRight size={11} /></button>
        </div>
      </aside>

      <div className={s.command}><AskJarvis domain="LIFE" placeholder="What matters right now?" /></div>
    </div>
  );

  /* ───────────── SCENE 2 · BUILD ───────────── */
  const active = nextMission ?? null;
  const nextUp = [...todayMissions.filter((m) => !m.done && m.id !== active?.id), ...upcoming].slice(0, 5);
  const build = (
    <div className={s.column}>
      <header className={s.sceneHead}>
        <span className={s.kicker}>LIFE</span>
        <h2 className={s.sceneTitle}>BUILD</h2>
        <span className={s.meta}>{todayMissions.filter((m) => m.done).length} / {todayMissions.length} COMPLETE TODAY</span>
      </header>

      {active ? (
        <section className={s.block}>
          <h3>ACTIVE MISSION</h3>
          {missionLine(active)}
        </section>
      ) : (
        <div className={s.emptyState}>
          <p>No active mission.</p>
          <small>Your next chapter needs a place on the calendar.</small>
        </div>
      )}

      {nextUp.length ? (
        <section className={s.block}>
          <h3>NEXT UP</h3>
          {nextUp.map((m) => missionLine(m, m.date !== date))}
        </section>
      ) : null}

      {overdue.length ? (
        <section className={s.block}>
          <h3>UNFINISHED FROM EARLIER DAYS</h3>
          <p className={s.note}>Choose deliberately: reschedule, finish, or remove. Nothing is marked complete automatically.</p>
          {overdue.map((m) => (
            <div className={s.lineRow} key={m.id}>
              <span className={s.meta}>{m.date}</span>
              <strong>{m.title}</strong>
              <button type="button" className={s.textLink} onClick={() => patchMission(m.id, { date: localDay() })}>MOVE TO TODAY</button>
            </div>
          ))}
        </section>
      ) : null}

      {completedRecent.length ? (
        <section className={s.block}>
          <h3>RECENTLY COMPLETED</h3>
          {completedRecent.map((m) => missionLine(m, true))}
        </section>
      ) : null}

      <div className={s.actionsCenter}>
        <button type="button" className={s.engage} onClick={() => setSheet("add")}><Plus size={13} /> ADD MISSION</button>
        <button type="button" className={s.textLink} onClick={() => goRef.current?.(2)}>PLAN AN EXPERIENCE <ArrowRight size={11} /></button>
      </div>
    </div>
  );

  /* ───────────── SCENE 3 · EXPLORE ───────────── */
  const visiblePlaces = showAllPlaces ? places : places.slice(0, 6);
  const explore = (
    <div className={s.column}>
      <header className={s.sceneHead}>
        <span className={s.kicker}>LIFE</span>
        <h2 className={s.sceneTitle}>EXPLORE</h2>
        <p className={s.lede}>Leave room to live. Pick something worth leaving the house for and put it on the calendar.</p>
      </header>

      <section className={s.block}>
        <h3>COMING UP</h3>
        {upcoming.length ? upcoming.slice(0, 4).map((m) => (
          <div className={s.lineRow} key={m.id}>
            <span className={s.meta}>{m.date}{m.time ? ` · ${m.time}` : ""}</span>
            <strong>{m.title}</strong>
            <button type="button" className={s.textLink} onClick={() => { setExpanded(m.id); goRef.current?.(3); }}>VIEW</button>
          </div>
        )) : <p className={s.note}>Plan one new place, live show, beach day, dinner, or night out this week. Give it a day, a budget, and enough time to enjoy it.</p>}
      </section>

      <nav className={s.destinations} aria-label="Destinations">
        {AREAS.map((area) => (
          <button key={area} type="button" aria-pressed={plan.area === area} onClick={() => { update((current) => ({ ...current, area })); setShowAllPlaces(false); }}>
            <span>{area === "All areas" ? "EVERYWHERE" : area.toUpperCase()}</span><ArrowRight size={14} />
          </button>
        ))}
      </nav>

      <div className={s.kinds} role="group" aria-label="Experience type">
        {KINDS.map((k) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setShowAllPlaces(false); }}>{k === "All types" ? "ALL" : k.toUpperCase()}</button>)}
      </div>

      <section className={s.block}>
        {visiblePlaces.map((place) => (
          <article className={s.place} key={place.id}>
            <div className={s.placeHead}>
              <strong>{place.title}</strong>
              <span className={s.meta}>{place.area.toUpperCase()} · {place.kind.toUpperCase()} · {place.cost}</span>
            </div>
            <p>{place.detail}</p>
            <div className={s.placeActions}>
              <a className={s.textLink} href={place.url} target="_blank" rel="noopener noreferrer">{place.source} <ArrowUpRight size={11} /></a>
              <button type="button" className={s.textLink} onClick={() => { setOuting(outing?.id === place.id ? null : place); setOutingDate(localDay()); setOutingTime(""); }}>PLAN THIS <Plus size={11} /></button>
            </div>
            {outing?.id === place.id ? (
              <form className={s.fieldRow} onSubmit={(e) => {
                e.preventDefault();
                if (!outingDate) return;
                if (addMission({ id: place.id, pillar: "experiences", title: place.mission, detail: `${place.detail} Check the official site for hours, cost, eligibility and registration. Include travel time.`, minutes: place.minutes, proof: "Went, participated, and noted one thing learned." }, outingDate, outingTime, place.id)) setOuting(null);
              }}>
                <label>DATE<input type="date" min={date} value={outingDate} required onChange={(e) => setOutingDate(e.target.value)} /></label>
                <label>TIME<input type="time" value={outingTime} onChange={(e) => setOutingTime(e.target.value)} /></label>
                <button type="submit" className={s.engage}>SAVE TO MY PLAN</button>
                <button type="button" className={s.textLink} onClick={() => setOuting(null)}>CANCEL</button>
              </form>
            ) : null}
          </article>
        ))}
        {!places.length ? <p className={s.note}>Nothing of that type here yet. Try another type or destination.</p> : null}
        {places.length > 6 ? (
          <button type="button" className={s.textLink} onClick={() => setShowAllPlaces(!showAllPlaces)}>{showAllPlaces ? "SHOW FEWER" : `SHOW ALL ${places.length}`}</button>
        ) : null}
      </section>
      <p className={s.footnote}>Show up with curiosity: ask a genuine question, listen, follow up when welcome. Verify hours, charges, parking and reservations on the official link before going. Saving a plan does not book or register you.</p>
    </div>
  );

  /* ───────────── SCENE 4 · REVIEW ───────────── */
  const review = (
    <div className={s.column}>
      <header className={s.sceneHead}>
        <span className={s.kicker}>LIFE · LAST 7 DAYS</span>
        <h2 className={s.sceneTitle}>REVIEW</h2>
      </header>

      <dl className={s.telemetry}>
        <div><dt>MISSIONS DONE</dt><dd>{weekDone.length}</dd></div>
        <div><dt>FOCUS</dt><dd>{weekFocus}<small> MIN</small></dd></div>
        <div><dt>AREAS MOVED</dt><dd>{coverage}<small> / 8</small></dd></div>
        <div><dt>ORDERS KEPT</dt><dd>{weekPriorities.done}<small> / {weekPriorities.total}</small></dd></div>
      </dl>

      <div className={s.weekStrip} aria-label="Consistency, last 7 days">
        {[...week].reverse().map((key) => {
          const d = plan.days[key];
          const kept = d ? d.priorities.filter((p) => p.done).length : 0;
          const total = d ? d.priorities.length : 0;
          const missions = plan.missions.filter((m) => m.done && (m.completedOn || m.date) === key).length;
          const any = kept > 0 || missions > 0 || (d?.focusMinutes ?? 0) > 0;
          return (
            <div key={key} className={`${s.weekDay} ${any ? s.weekDayOn : ""} ${key === date ? s.weekDayToday : ""}`} title={`${key}: ${kept}/${total} orders · ${missions} missions · ${d?.focusMinutes ?? 0} min focus`}>
              <span>{new Date(key + "T12:00:00").toLocaleDateString("en-US", { weekday: "short" }).toUpperCase()}</span>
              <i />
              <small>{total ? `${kept}/${total}` : "—"}</small>
            </div>
          );
        })}
      </div>

      <div className={s.reviewSplit}>
        <section className={s.block}>
          <h3>WHAT MOVED FORWARD</h3>
          {moved.length ? moved.map((p) => (
            <div className={s.areaLine} key={p.id}>
              <span>{p.label}</span><b>{p.count} / {p.target}</b>
              <div className={s.bar}><i style={{ width: `${Math.min(100, (p.count / p.target) * 100)}%` }} /></div>
            </div>
          )) : <p className={s.note}>Nothing recorded yet this week. Your first completed mission starts the record.</p>}
        </section>
        <section className={s.block}>
          <h3>WHAT GOT IGNORED</h3>
          {neglected.length ? <p className={s.neglected}>{neglected.map((p) => p.label).join(" · ")}</p> : <p className={s.note}>Every area moved this week.</p>}
          <button type="button" className={s.textLink} onClick={() => setSheet("areas")}>ALL LIFE AREAS <ArrowRight size={11} /></button>
        </section>
      </div>

      <section className={s.block}>
        <h3>AFTER-ACTION REVIEW · {date}</h3>
        {([["win", "WHAT DID I BUILD OR FOLLOW THROUGH ON?"], ["lesson", "WHAT PULLED ME OFF COURSE? WHAT CHANGES NEXT?"], ["tomorrow", "TOMORROW’S FIRST MOVE"]] as const).map(([key, label]) => (
          <label className={s.reviewField} key={key}>{label}<textarea rows={2} maxLength={1200} value={day[key]} onChange={(e) => { const value = e.target.value; changeDay((d) => ({ ...d, [key]: value })); }} /></label>
        ))}
        <p className={s.note}>Completion is feedback, not a measure of your worth.</p>
      </section>

      <details className={s.details}>
        <summary>MISSION HISTORY & PLANS · {plan.missions.length}</summary>
        {plan.missions.length ? [...plan.missions].sort((a, b) => b.date.localeCompare(a.date)).map((m) => missionLine(m, true)) : <p className={s.note}>Your first mission starts your record.</p>}
      </details>
      <details className={s.details}>
        <summary>EARLIER DAILY PLAN & PRIORITY HISTORY</summary>
        {DAY_BLOCKS.map((block) => (
          <label className={s.legacy} key={block.id}>
            <input type="checkbox" checked={!!day.blocks[block.id]} onChange={() => changeDay((d) => ({ ...d, blocks: { ...d.blocks, [block.id]: !d.blocks[block.id] } }))} />
            <span>{block.label}<small>{block.action}</small></span>
          </label>
        ))}
        {Object.entries(plan.days).sort(([a], [b]) => b.localeCompare(a)).slice(0, 14).map(([key, entry]) => (
          <div className={s.lineRow} key={key}><span className={s.meta}>{key}</span><span>{entry.priorities.filter((p) => p.done).length}/{entry.priorities.length} priorities · {entry.focusMinutes} min</span></div>
        ))}
      </details>
    </div>
  );

  return (
    <>
      <SceneDeck
        goRef={goRef}
        scenes={[
          { id: "today", label: "TODAY", content: today },
          { id: "build", label: "BUILD", content: build },
          { id: "explore", label: "EXPLORE", content: explore },
          { id: "review", label: "REVIEW", content: review },
        ]}
      />

      {toBody(<>
      {notice || error ? (
        <div className={`${s.toast} ${error ? s.toastError : ""}`} role={error ? "alert" : "status"}>
          <span>{error || notice}</span>
          {removed && !error ? (
            <button type="button" className={s.textLink} onClick={() => {
              if (update((current) => ({ ...current, missions: current.missions.some((m) => m.id === removed.id) ? current.missions : [...current.missions, removed] }))) { setRemoved(null); setNotice("Mission restored."); }
            }}>UNDO</button>
          ) : null}
          <button type="button" className={s.iconLink} aria-label="Dismiss" onClick={() => { setNotice(""); setError(""); setRemoved(null); }}><X size={13} /></button>
        </div>
      ) : null}

      {/* FOCUS MODE: the room dims; objective, timer, JARVIS. */}
      {plan.session && !focusMinimized ? (
        <div className={s.focusMode} role="dialog" aria-modal="true" aria-label="Focus mode">
          <span className={s.kicker}>FOCUS</span>
          <strong className={s.focusTitle}>{plan.session.title}</strong>
          <div className={s.timer} role="timer">{pad2(Math.floor(remaining / 60))}:{pad2(remaining % 60)}</div>
          <div className={s.focusActions}>
            <button type="button" className={s.engage} disabled={remaining > 0} onClick={() => endFocus(true)}>{remaining ? "IN PROGRESS" : "RECORD COMPLETED BLOCK"}</button>
            <button type="button" className={s.textLink} onClick={() => endFocus(false)}>CANCEL</button>
            <button type="button" className={s.textLink} onClick={() => setFocusMinimized(true)}><Minimize2 size={12} /> MINIMIZE</button>
          </div>
          <small className={s.note}>Record only time you actually focused. The timer does not monitor or block apps.</small>
        </div>
      ) : null}
      {plan.session && focusMinimized ? (
        <button type="button" className={s.focusPill} onClick={() => setFocusMinimized(false)} aria-label="Open focus">
          <i /> FOCUS {pad2(Math.floor(remaining / 60))}:{pad2(remaining % 60)}
        </button>
      ) : null}

      </>)}

      <JarvisOverlay open={sheet === "areas"} title="LIFE AREAS" subtitle="Distinct days with a completed mission, last 7 days" onClose={() => setSheet(null)}>
        <div className={s.sheet}>
          {pillarDays.map((p) => (
            <div className={s.areaLine} key={p.id}>
              <span>{p.label}</span><b>{p.count} / {p.target}<small> · {Math.min(100, Math.round((p.count / p.target) * 100))}%</small></b>
              <div className={s.bar}><i style={{ width: `${Math.min(100, (p.count / p.target) * 100)}%` }} /></div>
              <small className={s.areaIntent}>{p.intent}</small>
            </div>
          ))}
          <details className={s.details}>
            <summary>DAILY FOUNDATIONS</summary>
            <DomainGoals domain="LIFE" events={[]} />
          </details>
        </div>
      </JarvisOverlay>

      <JarvisOverlay open={sheet === "reset"} title="BREAK THE LOOP" subtitle="Move. Remove. Recommit." onClose={() => setSheet(null)}>
        <div className={s.sheet}>
          <label className={s.reviewField}>WHAT PULLED YOU OFF COURSE?
            <select value={trigger} onChange={(e) => setTrigger(e.target.value)}>{["Scrolling", "Netflix", "Vaping", "Porn or sexual urge", "Boredom", "Avoiding a task"].map((t) => <option key={t}>{t}</option>)}</select>
          </label>
          <ol className={s.steps}>
            <li><b>01 / MOVE</b> Stand up and change rooms.</li>
            <li><b>02 / REMOVE</b> {trigger === "Vaping" ? "Put the disposable out of reach." : "Close the content and put the phone away."}</li>
            <li><b>03 / RECOMMIT</b> Pray, name what you need, and choose one five-minute action.</li>
          </ol>
          <button type="button" className={s.engage} disabled={!!plan.session} onClick={() => startFocus("Clear my space and choose my next action", 5)}>START 5-MINUTE RESET <ArrowRight size={13} /></button>
          <p className={s.note}>Your trigger choice is not saved. Urges do not erase progress; choose the next action.</p>
        </div>
      </JarvisOverlay>

      <JarvisOverlay open={sheet === "add"} title="ADD MISSION" subtitle="Choose an area, choose an action, produce a result" onClose={() => setSheet(null)} wide>
        <div className={s.sheet}>
          <div className={s.kinds} role="group" aria-label="Life area">
            {PILLARS.map((p) => <button key={p.id} type="button" aria-pressed={pillar === p.id} onClick={() => setPillar(p.id)}>{p.label}</button>)}
          </div>
          <div className={s.sheetHead}>
            <p className={s.note}>{selected.intent}</p>
            <label className={s.lengthPick}>
              <select aria-label="Time available" value={available} onChange={(e) => setAvailable(Number(e.target.value))}>
                {[5, 15, 30, 60].map((m) => <option key={m} value={m}>UP TO {m} MIN</option>)}
              </select>
            </label>
          </div>
          {suggested.map((idea) => {
            const added = plan.missions.some((m) => m.sourceId === idea.id && m.date === date);
            return (
              <article className={s.place} key={idea.id}>
                <div className={s.placeHead}><strong>{idea.title}</strong><span className={s.meta}>{idea.minutes} MIN</span></div>
                <p>{idea.detail}</p>
                <span className={s.meta}>FINISH LINE · {idea.proof}</span>
                <div className={s.placeActions}>
                  <button type="button" className={s.textLink} disabled={added} onClick={() => addMission(idea)}>{added ? <><Check size={11} /> ON TODAY’S PLAN</> : <><Plus size={11} /> ADD TO TODAY</>}</button>
                </div>
              </article>
            );
          })}
          {!suggested.length ? <p className={s.note}>No {selected.label.toLowerCase()} mission fits this time window. Choose a longer block or add your own.</p> : null}
          <form className={s.fieldRow} onSubmit={(e) => {
            e.preventDefault();
            if (!custom.trim()) return;
            if (addMission({ id: crypto.randomUUID(), pillar, title: custom.trim(), detail: "Your own mission. Define the result and record it when finished.", minutes: customMinutes, proof: "Your completed result." })) setCustom("");
          }}>
            <label className={s.grow}>YOUR OWN {selected.label} MISSION<input value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={180} required placeholder="A concrete action and finish line" /></label>
            <label>MINUTES<input type="number" min={5} max={240} step={5} value={customMinutes} onChange={(e) => setCustomMinutes(Number(e.target.value))} required /></label>
            <button type="submit" className={s.engage}><Plus size={13} /> ADD</button>
          </form>
        </div>
      </JarvisOverlay>

      <JarvisOverlay open={sheet === "focus"} title="ENGAGE FOCUS" subtitle="One objective. One block." onClose={() => setSheet(null)}>
        <form className={s.sheet} onSubmit={(e) => { e.preventDefault(); const title = focusTitle.trim() || nextTitle; if (title) startFocus(title, focusLength); }}>
          <label className={s.reviewField}>OBJECTIVE<input value={focusTitle} maxLength={180} placeholder={nextTitle} onChange={(e) => setFocusTitle(e.target.value)} /></label>
          <label className={s.reviewField}>DURATION / MINUTES<input type="number" min={1} max={1440} step={1} inputMode="numeric" value={focusLength} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setFocusLength(Math.max(1, Math.min(1440, Number(e.target.value) || 1)))} /></label>
          <button type="submit" className={s.engage}><Focus size={13} /> START</button>
        </form>
      </JarvisOverlay>
    </>
  );
}
