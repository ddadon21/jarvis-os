"use client";

import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Download,
  ImagePlus,
  LogOut,
  Mail,
  Maximize2,
  NotebookPen,
  Plus,
  RotateCcw,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { ChangeEvent, FormEvent, useEffect, useMemo, useState, type ReactNode } from "react";
import fl from "./floating.module.css";
import { createPortal } from "react-dom";
import { getSupabaseBrowserClient } from "../lib/supabase-browser";
import { cloudAccessGranted } from "../lib/trading-cloud-access";
import { writeObsidianNote } from "../lib/obsidian-bridge-client";

type AccountStage = "EVAL" | "FUNDED";
type CloudStatus = "LOCAL" | "CONNECTING" | "SYNCING" | "SYNCED" | "ERROR";

type TradingAccount = {
  id: string;
  cloudId?: string;
  firm: string;
  label: string;
  stage: AccountStage;
  startBalance: number;
  currentBalance: number;
  lossLimit: number;
  profitTarget: number;
  fundedBuffer: number;
  requiredTradingDays: number;
  minimumQualifyingPnl: number;
  fundedPayoutCount: number;
  cycle: number;
};

type JournalEntry = {
  pnl: number | null;
  notes: string;
  hasImage: boolean;
  imageCount?: number;
  feeling?: string;
  tradeManagement?: string;
  errors?: string;
  sessionRating?: number | null;
};

type TradeImageItem = {
  id: string;
  url: string;
  /** Trade screenshots and trade videos share the journal's media list. */
  kind?: "image" | "video";
  fileName: string;
  objectPath?: string;
  localKey?: string;
  attachmentId?: string;
  source: "LOCAL" | "CLOUD";
};

type JournalMap = Record<string, JournalEntry>;

type LocalSnapshot = {
  accounts: TradingAccount[];
  selectedId: string;
  journal: JournalMap;
};

type ParsedEntryKey = {
  clientId: string;
  cycle: number;
  stage: AccountStage;
  day: string;
  phaseKey: string;
};

export type TradingAccountView = TradingAccount & {
  tradingDays: number;
  qualifyingDays: number;
  totalPnl: number;
  remaining: number;
  targetBalance: number;
};

const ACCOUNTS_KEY = "jarvis-trading-accounts-v1";
const SELECTED_KEY = "jarvis-trading-selected-account-v1";
const JOURNAL_KEY = "jarvis-trading-journal-v1";
const IMAGE_DB = "jarvis-trading-journal-images-v1";
/** Trade videos upload as recorded; Supabase's default per-file limit is 50 MB. */
const MAX_TRADE_VIDEO_BYTES = 50 * 1024 * 1024;
const IMAGE_STORE = "images";

const defaultAccount: TradingAccount = {
  id: "primary",
  firm: "Lucid Trading",
  label: "50K EVAL",
  stage: "EVAL",
  startBalance: 50000,
  currentBalance: 50000,
  lossLimit: 48000,
  profitTarget: 3000,
  fundedBuffer: 2000,
  requiredTradingDays: 5,
  minimumQualifyingPnl: 150,
  fundedPayoutCount: 0,
  cycle: 1,
};

function money(value: number) {
  if (!Number.isFinite(value)) return "—";
  return `${value < 0 ? "-" : ""}$${Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function pnlMoney(value: number | null) {
  if (value === null || !Number.isFinite(value)) return "";
  return `${value > 0 ? "+" : value < 0 ? "-" : ""}$${Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function clamp(value: number, min = 0, max = 100) {
  return Math.min(max, Math.max(min, value));
}

function asNumber(value: unknown, fallback = 0) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function phaseKey(account: TradingAccount) {
  return `${account.id}:cycle-${account.cycle}:${account.stage}`;
}

function entryKey(account: TradingAccount, day: string) {
  return `${phaseKey(account)}:${day}`;
}

function imageKey(account: TradingAccount, day: string) {
  return `${phaseKey(account)}:${day}:image`;
}

function imageItemKey(account: TradingAccount, day: string, id: string) {
  return `${imageKey(account, day)}:${id}`;
}

function parseEntryKey(key: string): ParsedEntryKey | null {
  const match = key.match(/^(.+):cycle-(\d+):(EVAL|FUNDED):(\d{4}-\d{2}-\d{2})$/);
  if (!match) return null;
  return {
    clientId: match[1],
    cycle: Number(match[2]),
    stage: match[3] as AccountStage,
    day: match[4],
    phaseKey: `${match[1]}:cycle-${match[2]}:${match[3]}`,
  };
}

function parseNumber(value: string, fallback: number) {
  if (value.trim() === "") return 0;
  const parsed = Number(value.replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : fallback;
}

const DWIGHT_RULES = [
  "Mark out 4H and 1D zones",
  "Identify trend",
  "Wait for price to hit HTF zone",
  "FOCUS",
  "Wait for confirmation back in my direction",
  "Look for entry",
] as const;

function safeObsidianFilePart(value: string) {
  return value.replace(/[<>:"/\\|?*]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 80) || "Trading Account";
}

function tradingRulesForDay(day: string) {
  try {
    const raw = window.localStorage.getItem("jarvis-trading-rules-v1");
    if (!raw) return DWIGHT_RULES.map(() => false);
    const parsed = JSON.parse(raw) as Record<string, boolean[]>;
    const saved = Array.isArray(parsed?.[day]) ? parsed[day] : [];
    return DWIGHT_RULES.map((_, index) => saved[index] === true);
  } catch {
    return DWIGHT_RULES.map(() => false);
  }
}

async function exportTradingDayToObsidian(account: TradingAccount, day: string, entry: JournalEntry) {
  if (typeof window === "undefined") return;
  const controller = window.localStorage.getItem("jarvis-observer-controller-v1");
  if (!controller) return;

  const rules = tradingRulesForDay(day);
  const imageCount = Math.max(0, entry.imageCount ?? (entry.hasImage ? 1 : 0));
  const rating = entry.sessionRating == null ? "Not rated" : `${"★".repeat(entry.sessionRating)}${"☆".repeat(5 - entry.sessionRating)} (${entry.sessionRating}/5)`;
  const pnl = entry.pnl == null ? "Not recorded" : pnlMoney(entry.pnl);
  const path = `02 Trading/Daily/${day} - ${safeObsidianFilePart(account.label)}.md`;

  const markdown = [
    "---",
    `date: ${day}`,
    "domain: trading",
    `firm: "${account.firm.replace(/"/g, "'")}"`,
    `account: "${account.label.replace(/"/g, "'")}"`,
    `stage: ${account.stage}`,
    `cycle: ${account.cycle}`,
    `pnl: ${entry.pnl ?? "null"}`,
    `rating: ${entry.sessionRating ?? "null"}`,
    `screenshots: ${imageCount}`,
    `review_complete: ${imageCount > 0 ? "true" : "false"}`,
    "---",
    "",
    `# Trading Review — ${day}`,
    "",
    "## Session",
    `- **Firm:** ${account.firm}`,
    `- **Account:** ${account.label}`,
    `- **Stage:** ${account.stage} · Cycle ${account.cycle}`,
    `- **Day P&L:** ${pnl}`,
    `- **Session rating:** ${rating}`,
    `- **Trade pictures:** ${imageCount}`,
    "",
    "## Review",
    "",
    "### 1. How did you feel trading today?",
    entry.feeling?.trim() || "_Not answered yet._",
    "",
    "### 2. Trade management?",
    entry.tradeManagement?.trim() || "_Not answered yet._",
    "",
    "### 3. Any errors?",
    entry.errors?.trim() || "_Not answered yet._",
    "",
    "### 4. Rate overall trading session",
    rating,
    "",
    "## Dwight's Rules",
    ...DWIGHT_RULES.map((rule, index) => `- [${rules[index] ? "x" : " "}] ${rule}`),
    "",
    "## Additional Notes",
    entry.notes?.trim() || "_No additional notes._",
    "",
    "> Source: JARVIS Trading Calendar · Supabase remains the structured source of truth.",
    "",
  ].join("\n");

  try {
    await writeObsidianNote(path, markdown);
  } catch {
    // Trading save must never fail because the local knowledge bridge is offline.
  }
}

function readLocalSnapshot(): LocalSnapshot {
  let accounts: TradingAccount[] = [defaultAccount];
  let selectedId = defaultAccount.id;
  let journal: JournalMap = {};

  try {
    const storedAccounts = window.localStorage.getItem(ACCOUNTS_KEY);
    const storedSelected = window.localStorage.getItem(SELECTED_KEY);
    const storedJournal = window.localStorage.getItem(JOURNAL_KEY);

    if (storedAccounts) {
      const parsed = JSON.parse(storedAccounts) as TradingAccount[];
      if (Array.isArray(parsed) && parsed.length) accounts = parsed;
    }
    if (storedSelected) selectedId = storedSelected;
    if (storedJournal) {
      const parsed = JSON.parse(storedJournal) as JournalMap;
      if (parsed && typeof parsed === "object") journal = parsed;
    }
  } catch {
    // Local cache is a fallback only. Cloud state becomes authoritative after sign-in.
  }

  if (!accounts.some((item) => item.id === selectedId)) selectedId = accounts[0]?.id ?? defaultAccount.id;
  return { accounts, selectedId, journal };
}

function openImageDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return Promise.resolve(null);

  return new Promise((resolve) => {
    const request = window.indexedDB.open(IMAGE_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(IMAGE_STORE)) {
        request.result.createObjectStore(IMAGE_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

async function putImage(key: string, blob: Blob) {
  const db = await openImageDb();
  if (!db) return false;

  return new Promise<boolean>((resolve) => {
    const tx = db.transaction(IMAGE_STORE, "readwrite");
    tx.objectStore(IMAGE_STORE).put(blob, key);
    tx.oncomplete = () => {
      db.close();
      resolve(true);
    };
    tx.onerror = () => {
      db.close();
      resolve(false);
    };
  });
}

async function getImage(key: string) {
  const db = await openImageDb();
  if (!db) return null;

  return new Promise<Blob | null>((resolve) => {
    const tx = db.transaction(IMAGE_STORE, "readonly");
    const request = tx.objectStore(IMAGE_STORE).get(key);
    request.onsuccess = () => {
      const result = request.result;
      db.close();
      resolve(result instanceof Blob ? result : null);
    };
    request.onerror = () => {
      db.close();
      resolve(null);
    };
  });
}

async function listLocalImages(prefix: string) {
  const db = await openImageDb();
  if (!db) return [] as Array<{ key: string; blob: Blob }>;

  return new Promise<Array<{ key: string; blob: Blob }>>((resolve) => {
    const items: Array<{ key: string; blob: Blob }> = [];
    const tx = db.transaction(IMAGE_STORE, "readonly");
    const request = tx.objectStore(IMAGE_STORE).openCursor();

    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const key = String(cursor.key);
      if ((key === prefix || key.startsWith(`${prefix}:`)) && cursor.value instanceof Blob) {
        items.push({ key, blob: cursor.value });
      }
      cursor.continue();
    };

    tx.oncomplete = () => {
      db.close();
      resolve(items);
    };
    tx.onerror = () => {
      db.close();
      resolve([]);
    };
  });
}

async function removeImage(key: string) {
  const db = await openImageDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    const tx = db.transaction(IMAGE_STORE, "readwrite");
    tx.objectStore(IMAGE_STORE).delete(key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      resolve();
    };
  });
}

async function compressImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const maxDimension = 1600;
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    return file;
  }

  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob ?? file), "image/jpeg", 0.82);
  });
}

function monthCells(cursor: Date) {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const start = new Date(cursor.getFullYear(), cursor.getMonth(), 1 - first.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
}

function makeAccount(index: number): TradingAccount {
  return {
    ...defaultAccount,
    id: `account-${Date.now()}-${index}`,
    label: `50K EVAL ${index}`,
  };
}

async function getPrimaryWorkspaceId(supabase: SupabaseClient) {
  const { data, error } = await supabase
    .from("jarvis_workspaces")
    .select("id")
    .eq("slug", "primary")
    .maybeSingle();

  if (error) throw error;
  return typeof data?.id === "string" ? data.id : null;
}

async function loadCloudSnapshot(supabase: SupabaseClient, workspaceId: string): Promise<LocalSnapshot | null> {
  const [{ data: accountRows, error: accountError }, { data: cycleRows, error: cycleError }, { data: dayRows, error: dayError }, { data: settingRow, error: settingError }] = await Promise.all([
    supabase
      .from("trading_accounts")
      .select("id,client_id,firm,label,stage,start_balance,current_balance,loss_limit,profit_target,funded_buffer,required_trading_days,minimum_qualifying_pnl,funded_payout_count,cycle_number,status")
      .eq("workspace_id", workspaceId)
      .neq("status", "ARCHIVED")
      .order("created_at", { ascending: true }),
    supabase
      .from("trading_account_cycles")
      .select("id,account_id,client_phase_key,cycle_number,stage")
      .eq("workspace_id", workspaceId),
    supabase
      .from("trading_days")
      .select("id,account_id,cycle_id,trade_date,realized_pnl,notes,screenshot_count,feeling,trade_management,errors,session_rating,client_entry_key")
      .eq("workspace_id", workspaceId)
      .order("trade_date", { ascending: true }),
    supabase
      .from("jarvis_settings")
      .select("value")
      .eq("workspace_id", workspaceId)
      .eq("scope", "TRADING")
      .eq("key", "selected_account")
      .maybeSingle(),
  ]);

  if (accountError) throw accountError;
  if (cycleError) throw cycleError;
  if (dayError) throw dayError;
  if (settingError) throw settingError;
  if (!accountRows?.length) return null;

  const accounts: TradingAccount[] = accountRows.map((row) => ({
    id: String(row.client_id || row.id),
    cloudId: String(row.id),
    firm: String(row.firm ?? "Unknown Firm"),
    label: String(row.label ?? "Trading Account"),
    stage: row.stage === "FUNDED" ? "FUNDED" : "EVAL",
    startBalance: asNumber(row.start_balance),
    currentBalance: asNumber(row.current_balance),
    lossLimit: asNumber(row.loss_limit),
    profitTarget: asNumber(row.profit_target),
    fundedBuffer: asNumber(row.funded_buffer),
    requiredTradingDays: Math.max(1, Math.round(asNumber(row.required_trading_days, 5))),
    minimumQualifyingPnl: Math.max(0, asNumber(row.minimum_qualifying_pnl, 150)),
    fundedPayoutCount: Math.max(0, Math.round(asNumber(row.funded_payout_count, 0))),
    cycle: Math.max(1, Math.round(asNumber(row.cycle_number, 1))),
  }));

  const accountClientId = new Map(accountRows.map((row) => [String(row.id), String(row.client_id || row.id)]));
  const cyclePhase = new Map(
    (cycleRows ?? []).map((row) => [
      String(row.id),
      String(row.client_phase_key || `${accountClientId.get(String(row.account_id))}:cycle-${row.cycle_number}:${row.stage}`),
    ]),
  );

  const journal: JournalMap = {};
  for (const row of dayRows ?? []) {
    const phase = row.cycle_id ? cyclePhase.get(String(row.cycle_id)) : null;
    const accountId = accountClientId.get(String(row.account_id));
    const key = row.client_entry_key || (phase && accountId ? `${phase}:${row.trade_date}` : null);
    if (!key) continue;
    journal[String(key)] = {
      pnl: row.realized_pnl == null ? null : asNumber(row.realized_pnl),
      notes: String(row.notes ?? ""),
      hasImage: asNumber(row.screenshot_count) > 0,
      imageCount: Math.max(0, Math.round(asNumber(row.screenshot_count))),
      feeling: String(row.feeling ?? ""),
      tradeManagement: String(row.trade_management ?? ""),
      errors: String(row.errors ?? ""),
      sessionRating: row.session_rating == null ? null : Math.max(1, Math.min(5, Math.round(asNumber(row.session_rating)))),
    };
  }

  const preferred = settingRow?.value && typeof settingRow.value === "object"
    ? String((settingRow.value as { clientId?: string }).clientId ?? "")
    : "";
  const selectedId = accounts.some((item) => item.id === preferred) ? preferred : accounts[0].id;

  return { accounts, selectedId, journal };
}

async function pushCloudSnapshot(
  supabase: SupabaseClient,
  workspaceId: string,
  accounts: TradingAccount[],
  journal: JournalMap,
  selectedId: string,
) {
  if (!accounts.length) return;

  const accountPayload = accounts.map((account) => ({
    workspace_id: workspaceId,
    client_id: account.id,
    firm: account.firm,
    label: account.label,
    stage: account.stage,
    status: "ACTIVE",
    start_balance: account.startBalance,
    current_balance: account.currentBalance,
    loss_limit: account.lossLimit,
    profit_target: account.profitTarget,
    funded_buffer: account.fundedBuffer,
    required_trading_days: account.requiredTradingDays,
    minimum_qualifying_pnl: account.minimumQualifyingPnl,
    funded_payout_count: account.fundedPayoutCount,
    cycle_number: account.cycle,
    source: "JARVIS CLOUD",
    metadata: { syncedFrom: "trading-account-manager" },
  }));

  const { error: accountUpsertError } = await supabase
    .from("trading_accounts")
    .upsert(accountPayload, { onConflict: "workspace_id,client_id" });
  if (accountUpsertError) throw accountUpsertError;

  const { data: accountRows, error: accountReadError } = await supabase
    .from("trading_accounts")
    .select("id,client_id")
    .eq("workspace_id", workspaceId)
    .in("client_id", accounts.map((item) => item.id));
  if (accountReadError) throw accountReadError;

  const cloudAccountByClient = new Map((accountRows ?? []).map((row) => [String(row.client_id), String(row.id)]));

  const phases = new Map<string, { clientId: string; cycle: number; stage: AccountStage }>();
  for (const account of accounts) {
    phases.set(phaseKey(account), { clientId: account.id, cycle: account.cycle, stage: account.stage });
  }
  for (const key of Object.keys(journal)) {
    const parsed = parseEntryKey(key);
    if (parsed) phases.set(parsed.phaseKey, { clientId: parsed.clientId, cycle: parsed.cycle, stage: parsed.stage });
  }

  const cyclePayload = [...phases.entries()].flatMap(([clientPhaseKey, phase]) => {
    const account = accounts.find((item) => item.id === phase.clientId);
    const accountId = cloudAccountByClient.get(phase.clientId);
    if (!account || !accountId) return [];
    const targetBalance = phase.stage === "EVAL"
      ? account.startBalance + Math.max(0, account.profitTarget)
      : account.startBalance + Math.max(0, account.fundedBuffer);

    return [{
      workspace_id: workspaceId,
      account_id: accountId,
      client_phase_key: clientPhaseKey,
      cycle_number: phase.cycle,
      stage: phase.stage,
      start_balance: account.startBalance,
      current_balance: account.currentBalance,
      loss_limit: account.lossLimit,
      target_balance: targetBalance,
      funded_buffer: account.fundedBuffer,
      required_trading_days: account.requiredTradingDays,
      minimum_qualifying_pnl: account.minimumQualifyingPnl,
      payout_count: account.fundedPayoutCount,
      metadata: { syncedFrom: "trading-account-manager" },
    }];
  });

  if (cyclePayload.length) {
    const { error: cycleUpsertError } = await supabase
      .from("trading_account_cycles")
      .upsert(cyclePayload, { onConflict: "workspace_id,client_phase_key" });
    if (cycleUpsertError) throw cycleUpsertError;
  }

  const phaseKeys = [...phases.keys()];
  const { data: cycleRows, error: cycleReadError } = phaseKeys.length
    ? await supabase
        .from("trading_account_cycles")
        .select("id,client_phase_key")
        .eq("workspace_id", workspaceId)
        .in("client_phase_key", phaseKeys)
    : { data: [], error: null };
  if (cycleReadError) throw cycleReadError;

  const cycleByPhase = new Map((cycleRows ?? []).map((row) => [String(row.client_phase_key), String(row.id)]));

  const dayPayload = Object.entries(journal).flatMap(([key, entry]) => {
    const parsed = parseEntryKey(key);
    if (!parsed) return [];
    const accountId = cloudAccountByClient.get(parsed.clientId);
    const cycleId = cycleByPhase.get(parsed.phaseKey);
    if (!accountId || !cycleId) return [];
    return [{
      workspace_id: workspaceId,
      account_id: accountId,
      cycle_id: cycleId,
      client_entry_key: key,
      trade_date: parsed.day,
      realized_pnl: entry.pnl,
      notes: entry.notes,
      screenshot_count: Math.max(0, Math.round(entry.imageCount ?? (entry.hasImage ? 1 : 0))),
      feeling: entry.feeling ?? "",
      trade_management: entry.tradeManagement ?? "",
      errors: entry.errors ?? "",
      session_rating: entry.sessionRating ?? null,
      metadata: { syncedFrom: "trading-account-manager" },
    }];
  });

  if (dayPayload.length) {
    const { error: dayUpsertError } = await supabase
      .from("trading_days")
      .upsert(dayPayload, { onConflict: "workspace_id,client_entry_key" });
    if (dayUpsertError) throw dayUpsertError;
  }

  const { error: settingError } = await supabase
    .from("jarvis_settings")
    .upsert({
      workspace_id: workspaceId,
      scope: "TRADING",
      key: "selected_account",
      value: { clientId: selectedId },
    }, { onConflict: "workspace_id,scope,key" });
  if (settingError) throw settingError;
}

async function requestIndicatorLearning(supabase: SupabaseClient, tradingDayId: string) {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;

    await fetch("/api/trading/indicator-learning", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ tradingDayId }),
    });
  } catch {
    // Indicator learning is a background research lane. Journal saving remains primary.
  }
}

async function getCloudTradingDay(supabase: SupabaseClient, workspaceId: string, key: string) {
  const { data, error } = await supabase
    .from("trading_days")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("client_entry_key", key)
    .maybeSingle();
  if (error) throw error;
  return data?.id ? String(data.id) : null;
}

async function getCloudImages(supabase: SupabaseClient, workspaceId: string, tradingDayId: string) {
  const { data: rows, error } = await supabase
    .from("jarvis_attachments")
    .select("id,object_path,file_name,mime_type,created_at")
    .eq("workspace_id", workspaceId)
    .eq("entity_type", "trading_day")
    .eq("entity_id", tradingDayId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  if (!rows?.length) return [] as TradeImageItem[];

  const items: TradeImageItem[] = [];
  for (const row of rows) {
    const objectPath = String(row.object_path);
    const { data, error: signedError } = await supabase.storage
      .from("jarvis-attachments")
      .createSignedUrl(objectPath, 60 * 60);
    if (signedError || !data?.signedUrl) continue;
    items.push({
      id: String(row.id),
      attachmentId: String(row.id),
      objectPath,
      fileName: String(row.file_name || "trade-image.jpg"),
      url: data.signedUrl,
      kind: String(row.mime_type ?? "").startsWith("video/") ? "video" : "image",
      source: "CLOUD",
    });
  }
  return items;
}


async function migrateLocalImagesToCloud(
  supabase: SupabaseClient,
  workspaceId: string,
  snapshot: LocalSnapshot,
) {
  for (const [key, entry] of Object.entries(snapshot.journal)) {
    if (!entry.hasImage) continue;
    const parsed = parseEntryKey(key);
    if (!parsed) continue;
    const account = snapshot.accounts.find((item) => item.id === parsed.clientId);
    if (!account) continue;

    const localImages = await listLocalImages(`${key}:image`);
    if (!localImages.length) continue;

    const tradingDayId = await getCloudTradingDay(supabase, workspaceId, key);
    if (!tradingDayId) continue;

    const { count, error: countError } = await supabase
      .from("jarvis_attachments")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .eq("entity_type", "trading_day")
      .eq("entity_id", tradingDayId);
    if (countError) throw countError;

    const alreadyStored = Math.max(0, count ?? 0);
    const safePhase = parsed.phaseKey.replace(/[^a-zA-Z0-9_-]/g, "_");
    const pending = localImages.slice(alreadyStored);

    for (const [index, localImage] of pending.entries()) {
      const suffix = crypto.randomUUID();
      const objectPath = `${workspaceId}/trading/${account.id}/${safePhase}/${parsed.day}/migrated-${index + alreadyStored + 1}-${suffix}.jpg`;

      const { error: uploadError } = await supabase.storage
        .from("jarvis-attachments")
        .upload(objectPath, localImage.blob, { contentType: "image/jpeg", upsert: false });
      if (uploadError) throw uploadError;

      const { error: attachmentError } = await supabase.from("jarvis_attachments").insert({
        workspace_id: workspaceId,
        domain: "TRADING",
        entity_type: "trading_day",
        entity_id: tradingDayId,
        bucket: "jarvis-attachments",
        object_path: objectPath,
        file_name: `trade-${parsed.day}-${index + alreadyStored + 1}.jpg`,
        mime_type: "image/jpeg",
        size_bytes: localImage.blob.size,
        metadata: {
          clientEntryKey: key,
          clientId: parsed.clientId,
          tradeDate: parsed.day,
          migratedFrom: "indexeddb",
          localKey: localImage.key,
        },
      });
      if (attachmentError) throw attachmentError;
    }

    const finalCount = alreadyStored + pending.length;
    if (finalCount > 0) {
      await supabase
        .from("trading_days")
        .update({ screenshot_count: finalCount })
        .eq("workspace_id", workspaceId)
        .eq("id", tradingDayId);

      for (const localImage of localImages) {
        await removeImage(localImage.key);
      }
    }
  }
}

export type AccountScenes = {
  summary: ReactNode;
  calendar: ReactNode;
  /** P&L per day (YYYY-MM-DD) entered in the trading calendar for this account phase.
   *  Null unless signed in to JARVIS Cloud: the calendar is private to the signed-in owner. */
  dailyPnl: Record<string, number> | null;
  journal: ReactNode;
  edit: ReactNode;
  accountLabel: string;
};

export default function TradingAccountManager({
  onAccountChange,
  floating = false,
  renderScenes,
  tier2Extra,
}: {
  onAccountChange?: (account: TradingAccountView | null) => void;
  /** Floating JARVIS mode: this component hands its parts to the caller's scene system. */
  floating?: boolean;
  renderScenes?: (parts: AccountScenes) => ReactNode;
  /** Quieter second-tier facts shown between loss limit and target (trades left, risk, payouts). */
  tier2Extra?: ReactNode;
}) {
  const [accounts, setAccounts] = useState<TradingAccount[]>([defaultAccount]);
  const [selectedId, setSelectedId] = useState(defaultAccount.id);
  const [journal, setJournal] = useState<JournalMap>({});
  const [hydrated, setHydrated] = useState(false);
  const [monthCursor, setMonthCursor] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState(() => dateKey(new Date()));
  const [draftPnl, setDraftPnl] = useState("");
  const [draftNotes, setDraftNotes] = useState("");
  const [draftFeeling, setDraftFeeling] = useState("");
  const [draftTradeManagement, setDraftTradeManagement] = useState("");
  const [draftErrors, setDraftErrors] = useState("");
  const [draftRating, setDraftRating] = useState<number | null>(null);
  const [requiredDaysDraft, setRequiredDaysDraft] = useState("5");
  const [imageItems, setImageItems] = useState<TradeImageItem[]>([]);
  const [activeImage, setActiveImage] = useState<TradeImageItem | null>(null);
  const [imageRevision, setImageRevision] = useState(0);
  const [imageBusy, setImageBusy] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [cloudReady, setCloudReady] = useState(false);
  // The user the workspace access check succeeded for. Access never carries over to a
  // different signed-in user (see lib/trading-cloud-access.ts).
  const [cloudGrantedTo, setCloudGrantedTo] = useState<string | null>(null);
  const cloudAccess = cloudAccessGranted({ userId: user?.id, grantedTo: cloudGrantedTo, workspaceId, ready: cloudReady });
  const [cloudStatus, setCloudStatus] = useState<CloudStatus>("LOCAL");
  const [cloudMessage, setCloudMessage] = useState("Local cache active");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");

  useEffect(() => {
    const local = readLocalSnapshot();
    setAccounts(local.accounts);
    setSelectedId(local.selectedId);
    setJournal(local.journal);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    window.localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
    window.dispatchEvent(new CustomEvent("jarvis-trading-account-updated"));
  }, [accounts, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    window.localStorage.setItem(SELECTED_KEY, selectedId);
    window.dispatchEvent(new CustomEvent("jarvis-trading-account-updated"));
  }, [selectedId, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    window.localStorage.setItem(JOURNAL_KEY, JSON.stringify(journal));
    window.dispatchEvent(new CustomEvent("jarvis-trading-account-updated"));
  }, [journal, hydrated]);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    let active = true;

    void supabase.auth.getUser().then(({ data }) => {
      if (active) setUser(data.user ?? null);
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setUser(session?.user ?? null);
      if (!session?.user) {
        setWorkspaceId(null);
        setCloudReady(false);
        setCloudGrantedTo(null);
        setCloudStatus("LOCAL");
        setCloudMessage("Local cache active");
      }
    });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!hydrated || !user) return;
    const currentUserId = user.id;
    let cancelled = false;
    const supabase = getSupabaseBrowserClient();

    async function initializeCloud() {
      // A new user (including a direct switch between accounts) starts with no access.
      setWorkspaceId(null);
      setCloudReady(false);
      setCloudGrantedTo(null);
      setCloudStatus("CONNECTING");
      setCloudMessage("Connecting permanent memory…");

      try {
        const id = await getPrimaryWorkspaceId(supabase);
        if (cancelled) return;
        if (!id) {
          setCloudStatus("ERROR");
          setCloudMessage("Signed in, but this account does not have JARVIS workspace access.");
          return;
        }

        setWorkspaceId(id);
        setCloudGrantedTo(currentUserId);
        const remote = await loadCloudSnapshot(supabase, id);
        if (cancelled) return;

        let activeSnapshot: LocalSnapshot | null = remote;
        if (remote) {
          setAccounts(remote.accounts);
          setSelectedId(remote.selectedId);
          setJournal(remote.journal);
        } else {
          const local = readLocalSnapshot();
          await pushCloudSnapshot(supabase, id, local.accounts, local.journal, local.selectedId);
          if (cancelled) return;
          const migrated = await loadCloudSnapshot(supabase, id);
          activeSnapshot = migrated ?? local;
          if (migrated) {
            setAccounts(migrated.accounts);
            setSelectedId(migrated.selectedId);
            setJournal(migrated.journal);
          }
        }

        if (activeSnapshot) {
          await migrateLocalImagesToCloud(supabase, id, activeSnapshot);
        }

        if (cancelled) return;
        setCloudReady(true);
        setCloudStatus("SYNCED");
        setCloudMessage("Permanent memory synced");
      } catch (error) {
        if (cancelled) return;
        setCloudStatus("ERROR");
        setCloudMessage(error instanceof Error ? error.message : "Cloud sync failed");
      }
    }

    void initializeCloud();
    return () => {
      cancelled = true;
    };
  }, [hydrated, user?.id]);

  useEffect(() => {
    if (!hydrated || !cloudAccess || !workspaceId || !user) return;
    const supabase = getSupabaseBrowserClient();
    const timer = window.setTimeout(() => {
      setCloudStatus("SYNCING");
      setCloudMessage("Saving to permanent memory…");
      void pushCloudSnapshot(supabase, workspaceId, accounts, journal, selectedId)
        .then(async () => {
          setCloudStatus("SYNCED");
          setCloudMessage("Permanent memory synced");

          const activeAccount = accounts.find((item) => item.id === selectedId) ?? accounts[0] ?? null;
          if (!activeAccount) return;
          const key = entryKey(activeAccount, selectedDay);
          const entry = journal[key];
          const hasLearningEvidence = Boolean(
            entry?.hasImage ||
            entry?.notes.trim() ||
            entry?.feeling?.trim() ||
            entry?.tradeManagement?.trim() ||
            entry?.errors?.trim()
          );
          if (!hasLearningEvidence) return;
          const tradingDayId = await getCloudTradingDay(supabase, workspaceId, key);
          if (tradingDayId) void requestIndicatorLearning(supabase, tradingDayId);
        })
        .catch((error) => {
          setCloudStatus("ERROR");
          setCloudMessage(error instanceof Error ? error.message : "Cloud sync failed");
        });
    }, 800);

    return () => window.clearTimeout(timer);
  }, [accounts, journal, selectedId, selectedDay, hydrated, cloudAccess, workspaceId, user?.id]);

  const account = accounts.find((item) => item.id === selectedId) ?? accounts[0] ?? null;

  useEffect(() => {
    if (!account && accounts.length) setSelectedId(accounts[0].id);
  }, [account, accounts]);

  useEffect(() => {
    if (!account) return;
    setRequiredDaysDraft(String(account.requiredTradingDays || 5));
  }, [account?.id, account?.stage, account?.requiredTradingDays]);

  const phasePrefix = account ? `${phaseKey(account)}:` : "";
  const phaseEntries = useMemo(() => {
    if (!account) return [] as Array<[string, JournalEntry]>;
    return Object.entries(journal).filter(([key]) => key.startsWith(phasePrefix));
  }, [account, journal, phasePrefix]);

  const totalPnl = useMemo(
    () => phaseEntries.reduce((sum, [, entry]) => sum + (entry.pnl ?? 0), 0),
    [phaseEntries],
  );
  const tradingDays = useMemo(
    () => phaseEntries.filter(([, entry]) =>
      entry.pnl !== null ||
      entry.notes.trim() ||
      entry.hasImage ||
      Boolean(entry.feeling?.trim()) ||
      Boolean(entry.tradeManagement?.trim()) ||
      Boolean(entry.errors?.trim()) ||
      entry.sessionRating != null
    ).length,
    [phaseEntries],
  );
  const qualifyingDays = useMemo(
    () => account?.stage === "FUNDED"
      ? phaseEntries.filter(([, entry]) => typeof entry.pnl === "number" && entry.pnl >= account.minimumQualifyingPnl).length
      : tradingDays,
    [account?.minimumQualifyingPnl, account?.stage, phaseEntries, tradingDays],
  );

  const targetBalance = account
    ? account.stage === "EVAL"
      ? account.startBalance + Math.max(0, account.profitTarget)
      : account.startBalance + Math.max(0, account.fundedBuffer)
    : 0;
  const progress = account && targetBalance > account.lossLimit
    ? clamp(((account.currentBalance - account.lossLimit) / (targetBalance - account.lossLimit)) * 100)
    : 0;
  const dayProgress = account?.stage === "FUNDED" && account.requiredTradingDays > 0
    ? clamp((qualifyingDays / account.requiredTradingDays) * 100)
    : 0;
  const remaining = account ? Math.max(0, targetBalance - account.currentBalance) : 0;

  useEffect(() => {
    if (!account) {
      onAccountChange?.(null);
      return;
    }
    onAccountChange?.({
      ...account,
      tradingDays,
      qualifyingDays,
      totalPnl,
      remaining,
      targetBalance,
    });
  }, [account, onAccountChange, qualifyingDays, remaining, targetBalance, totalPnl, tradingDays]);

  useEffect(() => {
    if (!account) return;
    const current = journal[entryKey(account, selectedDay)];
    setDraftPnl(current?.pnl === null || current?.pnl === undefined ? "" : String(current.pnl));
    setDraftNotes(current?.notes ?? "");
    setDraftFeeling(current?.feeling ?? "");
    setDraftTradeManagement(current?.tradeManagement ?? "");
    setDraftErrors(current?.errors ?? "");
    setDraftRating(current?.sessionRating ?? null);
  }, [account, journal, selectedDay]);

  useEffect(() => {
    let active = true;
    const objectUrls: string[] = [];

    async function load() {
      if (!account) {
        setImageItems([]);
        return;
      }

      if (cloudAccess && workspaceId && user) {
        try {
          const supabase = getSupabaseBrowserClient();
          const dayId = await getCloudTradingDay(supabase, workspaceId, entryKey(account, selectedDay));
          if (dayId) {
            const cloudImages = await getCloudImages(supabase, workspaceId, dayId);
            if (!active) return;
            if (cloudImages.length) {
              setImageItems(cloudImages);
              return;
            }
          }
        } catch {
          // Fall through to local cache.
        }
      }

      const localImages = await listLocalImages(imageKey(account, selectedDay));
      if (!active) return;
      const items = localImages.map(({ key, blob }, index) => {
        const url = URL.createObjectURL(blob);
        objectUrls.push(url);
        return {
          id: key,
          localKey: key,
          fileName: `trade-${selectedDay}-${index + 1}.${blob.type.startsWith("video/") ? "mp4" : "jpg"}`,
          url,
          kind: blob.type.startsWith("video/") ? ("video" as const) : ("image" as const),
          source: "LOCAL" as const,
        };
      });
      setImageItems(items);
    }

    void load();
    return () => {
      active = false;
      for (const url of objectUrls) URL.revokeObjectURL(url);
    };
  }, [account, selectedDay, journal, cloudAccess, workspaceId, user?.id, imageRevision]);

  function patchAccount(patch: Partial<TradingAccount>) {
    if (!account) return;
    setAccounts((current) => current.map((item) => item.id === account.id ? { ...item, ...patch } : item));
  }

  function addAccount() {
    const next = makeAccount(accounts.length + 1);
    setAccounts((current) => [...current, next]);
    setSelectedId(next.id);
    setSelectedDay(dateKey(new Date()));
    setMonthCursor(new Date());
  }

  async function archiveCloudAccount(clientId: string) {
    if (!cloudAccess || !workspaceId || !user) return;
    const supabase = getSupabaseBrowserClient();
    await supabase
      .from("trading_accounts")
      .update({ status: "ARCHIVED" })
      .eq("workspace_id", workspaceId)
      .eq("client_id", clientId);
  }

  function deleteAccount() {
    if (!account || accounts.length === 1) return;
    if (!window.confirm(`Archive ${account.label}? Its cloud history will be preserved.`)) return;
    const deletingId = account.id;
    const next = accounts.filter((item) => item.id !== deletingId);
    setAccounts(next);
    setSelectedId(next[0].id);
    void archiveCloudAccount(deletingId);
  }

  async function recordCycleOutcome(target: TradingAccount, outcome: "PASSED" | "BLOWN") {
    if (!cloudAccess || !workspaceId || !user) return;
    const supabase = getSupabaseBrowserClient();
    try {
      await pushCloudSnapshot(supabase, workspaceId, accounts, journal, selectedId);
      await supabase
        .from("trading_account_cycles")
        .update({ outcome, ended_at: new Date().toISOString() })
        .eq("workspace_id", workspaceId)
        .eq("client_phase_key", phaseKey(target));

      await supabase.from("jarvis_events").insert({
        workspace_id: workspaceId,
        domain: "TRADING",
        event_type: outcome === "PASSED" ? "trading.account_passed" : "trading.account_blown",
        source: "jarvis.trading.account-manager",
        importance: "IMPORTANT",
        summary: outcome === "PASSED"
          ? `${target.label} evaluation passed.`
          : `${target.label} cycle marked blown and reset.`,
        entity_type: "trading_account",
        entity_id: target.cloudId ?? null,
        payload: { clientId: target.id, cycle: target.cycle, stage: target.stage },
      });
    } catch {
      // The local transition still completes and will sync again when cloud recovers.
    }
  }

  function resetBlownAccount() {
    if (!account) return;
    if (!window.confirm("Reset this account as a fresh evaluation? The old calendar and cloud history stay archived under the previous cycle.")) return;
    void recordCycleOutcome(account, "BLOWN");
    patchAccount({
      stage: "EVAL",
      label: /FUNDED/i.test(account.label) ? account.label.replace(/FUNDED/gi, "EVAL") : account.label,
      currentBalance: account.startBalance,
      requiredTradingDays: 5,
      minimumQualifyingPnl: 150,
      fundedPayoutCount: 0,
      cycle: account.cycle + 1,
    });
    setSelectedDay(dateKey(new Date()));
    setMonthCursor(new Date());
  }

  function markPassed() {
    if (!account || account.stage !== "EVAL") return;
    if (!window.confirm("Mark this evaluation as passed and start a fresh funded calendar?")) return;
    void recordCycleOutcome(account, "PASSED");
    patchAccount({
      stage: "FUNDED",
      label: /EVAL/i.test(account.label) ? account.label.replace(/EVAL/gi, "FUNDED") : account.label,
      currentBalance: account.startBalance,
      requiredTradingDays: 5,
      minimumQualifyingPnl: 150,
      fundedPayoutCount: 0,
    });
    setSelectedDay(dateKey(new Date()));
    setMonthCursor(new Date());
  }

  function saveJournal() {
    if (!account) return;
    const key = entryKey(account, selectedDay);
    const previous = journal[key] ?? { pnl: null, notes: "", hasImage: false };
    const nextPnl = draftPnl.trim() === "" ? null : parseNumber(draftPnl, previous.pnl ?? 0);
    const delta = (nextPnl ?? 0) - (previous.pnl ?? 0);

    const nextEntry: JournalEntry = {
      pnl: nextPnl,
      notes: draftNotes,
      feeling: draftFeeling,
      tradeManagement: draftTradeManagement,
      errors: draftErrors,
      sessionRating: draftRating,
      hasImage: previous.hasImage,
      imageCount: previous.imageCount ?? (previous.hasImage ? 1 : 0),
    };

    setJournal((current) => ({
      ...current,
      [key]: nextEntry,
    }));

    void exportTradingDayToObsidian(account, selectedDay, nextEntry);

    if (delta !== 0) {
      patchAccount({ currentBalance: account.currentBalance + delta });
    }
  }

  async function uploadImageToCloud(
    targetAccount: TradingAccount,
    day: string,
    blob: Blob,
    fileName: string,
    imageId: string,
  ) {
    if (!cloudAccess || !workspaceId || !user) return;
    const isVideo = blob.type.startsWith("video/");
    const extension = isVideo ? (blob.type.includes("quicktime") ? "mov" : blob.type.includes("webm") ? "webm" : "mp4") : "jpg";
    const contentType = isVideo ? blob.type : "image/jpeg";
    const supabase = getSupabaseBrowserClient();
    const dayKey = entryKey(targetAccount, day);
    const tradingDayId = await getCloudTradingDay(supabase, workspaceId, dayKey);
    if (!tradingDayId) throw new Error("Trading day is not ready for image upload.");

    const safePhase = phaseKey(targetAccount).replace(/[^a-zA-Z0-9_-]/g, "_");
    const objectPath = `${workspaceId}/trading/${targetAccount.id}/${safePhase}/${day}/trade-${imageId}.${extension}`;
    const { error: uploadError } = await supabase.storage
      .from("jarvis-attachments")
      .upload(objectPath, blob, { contentType, upsert: false });
    if (uploadError) throw uploadError;

    const { error: attachmentError } = await supabase.from("jarvis_attachments").insert({
      workspace_id: workspaceId,
      domain: "TRADING",
      entity_type: "trading_day",
      entity_id: tradingDayId,
      bucket: "jarvis-attachments",
      object_path: objectPath,
      file_name: fileName,
      mime_type: contentType,
      size_bytes: blob.size,
      metadata: { clientEntryKey: dayKey, clientId: targetAccount.id, tradeDate: day, imageId, kind: isVideo ? "video" : "image" },
    });
    if (attachmentError) throw attachmentError;
  }

  async function onImageChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []).slice(0, 12);
    event.target.value = "";
    if (!account || !files.length) return;

    setImageBusy(true);
    try {
      const prepared: Array<{ blob: Blob; localKey: string; fileName: string; imageId: string }> = [];
      for (const [index, file] of files.entries()) {
        const isVideo = file.type.startsWith("video/");
        // Videos are stored as recorded (no re-encoding); keep them to a reasonable size for upload.
        if (isVideo && file.size > MAX_TRADE_VIDEO_BYTES) {
          setCloudMessage(`${file.name} is over ${Math.round(MAX_TRADE_VIDEO_BYTES / 1_000_000)} MB. Trim the clip and add it again.`);
          continue;
        }
        const compressed = isVideo ? file : await compressImage(file);
        const imageId = crypto.randomUUID();
        const localKey = imageItemKey(account, selectedDay, imageId);
        const saved = await putImage(localKey, compressed);
        if (!saved) continue;
        prepared.push({
          blob: compressed,
          localKey,
          imageId,
          fileName: file.name?.trim() || `trade-${selectedDay}-${index + 1}.${isVideo ? "mp4" : "jpg"}`,
        });
      }
      if (!prepared.length) return;

      const key = entryKey(account, selectedDay);
      const previous = journal[key] ?? { pnl: null, notes: "", hasImage: false, imageCount: 0 };
      const previousCount = Math.max(0, previous.imageCount ?? (previous.hasImage ? 1 : 0));
      const nextCount = previousCount + prepared.length;
      const nextJournal: JournalMap = {
        ...journal,
        [key]: { ...previous, hasImage: true, imageCount: nextCount },
      };
      setJournal(nextJournal);

      if (cloudAccess && workspaceId && user) {
        setCloudStatus("SYNCING");
        setCloudMessage(`Uploading ${prepared.length} trade image${prepared.length === 1 ? "" : "s"}…`);
        const supabase = getSupabaseBrowserClient();
        await pushCloudSnapshot(supabase, workspaceId, accounts, nextJournal, selectedId);

        for (const image of prepared) {
          await uploadImageToCloud(account, selectedDay, image.blob, image.fileName, image.imageId);
          await removeImage(image.localKey);
        }

        const tradingDayId = await getCloudTradingDay(supabase, workspaceId, key);
        if (tradingDayId) {
          const { count } = await supabase
            .from("jarvis_attachments")
            .select("id", { count: "exact", head: true })
            .eq("workspace_id", workspaceId)
            .eq("entity_type", "trading_day")
            .eq("entity_id", tradingDayId);
          const actualCount = Math.max(0, count ?? nextCount);
          await supabase.from("trading_days").update({ screenshot_count: actualCount }).eq("id", tradingDayId);
          setJournal((current) => ({
            ...current,
            [key]: { ...(current[key] ?? previous), hasImage: actualCount > 0, imageCount: actualCount },
          }));
          void exportTradingDayToObsidian(account, selectedDay, {
            ...(nextJournal[key] ?? previous),
            hasImage: actualCount > 0,
            imageCount: actualCount,
          });
          void requestIndicatorLearning(supabase, tradingDayId);
        }

        setCloudStatus("SYNCED");
        setCloudMessage("Permanent memory synced");
      }

      setImageRevision((value) => value + 1);
    } catch (error) {
      setCloudStatus("ERROR");
      setCloudMessage(error instanceof Error ? error.message : "Image upload failed");
    } finally {
      setImageBusy(false);
    }
  }

  async function deleteImage(item: TradeImageItem) {
    if (!account) return;
    const key = entryKey(account, selectedDay);
    const previous = journal[key] ?? { pnl: null, notes: "", hasImage: false, imageCount: 0 };

    try {
      if (item.localKey) await removeImage(item.localKey);

      let remainingCount = Math.max(0, (previous.imageCount ?? imageItems.length) - 1);

      if (item.source === "CLOUD" && cloudAccess && workspaceId && user && item.attachmentId) {
        const supabase = getSupabaseBrowserClient();
        const staleLocalImages = await listLocalImages(imageKey(account, selectedDay));
        for (const localImage of staleLocalImages) await removeImage(localImage.key);

        if (item.objectPath) {
          const { error: removeError } = await supabase.storage.from("jarvis-attachments").remove([item.objectPath]);
          if (removeError) throw removeError;
        }

        const { error: deleteError } = await supabase
          .from("jarvis_attachments")
          .delete()
          .eq("workspace_id", workspaceId)
          .eq("id", item.attachmentId);
        if (deleteError) throw deleteError;

        const tradingDayId = await getCloudTradingDay(supabase, workspaceId, key);
        if (tradingDayId) {
          const { count, error: countError } = await supabase
            .from("jarvis_attachments")
            .select("id", { count: "exact", head: true })
            .eq("workspace_id", workspaceId)
            .eq("entity_type", "trading_day")
            .eq("entity_id", tradingDayId);
          if (countError) throw countError;
          remainingCount = Math.max(0, count ?? 0);
          await supabase.from("trading_days").update({ screenshot_count: remainingCount }).eq("id", tradingDayId);
        }
      }

      const nextJournal: JournalMap = {
        ...journal,
        [key]: { ...previous, hasImage: remainingCount > 0, imageCount: remainingCount },
      };
      setJournal(nextJournal);
      void exportTradingDayToObsidian(account, selectedDay, nextJournal[key]);
      if (activeImage?.id === item.id) setActiveImage(null);
      setImageRevision((value) => value + 1);
    } catch (error) {
      setCloudStatus("ERROR");
      setCloudMessage(error instanceof Error ? error.message : "Image removal failed");
    }
  }

  async function downloadTradeImage(item: TradeImageItem) {
    try {
      let response: Response;

      if (item.source === "CLOUD" && item.attachmentId) {
        const { data: sessionData } = await getSupabaseBrowserClient().auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token) throw new Error("JARVIS Cloud session expired.");

        response = await fetch(`/api/trading/image/download?id=${encodeURIComponent(item.attachmentId)}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
      } else {
        response = await fetch(item.url);
      }

      if (!response.ok) throw new Error("Could not download image.");
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = item.fileName || `trade-${selectedDay}.jpg`;
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    } catch (error) {
      setCloudStatus("ERROR");
      setCloudMessage(error instanceof Error ? error.message : "Image download failed");
    }
  }

  function closeImageViewer() {
    setActiveImage(null);
  }

  useEffect(() => {
    if (!activeImage) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeImageViewer();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeImage]);

  async function signInToCloud(event: FormEvent) {
    event.preventDefault();
    const email = authEmail.trim();
    const password = authPassword;
    if (!email || !password) return;

    const supabase = getSupabaseBrowserClient();
    setCloudStatus("CONNECTING");
    setCloudMessage("Signing into permanent memory…");

    const { error } = await supabase.auth.signInWithPassword({ email, password });

    if (error) {
      setCloudStatus("ERROR");
      setCloudMessage(error.message);
      return;
    }

    setCloudMessage("Signed in. Loading permanent memory…");
  }

  async function createCloudOwner() {
    const email = authEmail.trim();
    const password = authPassword;
    if (!email || password.length < 6) {
      setCloudStatus("ERROR");
      setCloudMessage("Enter your email and a password with at least 6 characters.");
      return;
    }

    const supabase = getSupabaseBrowserClient();
    setCloudStatus("CONNECTING");
    setCloudMessage("Creating secure JARVIS owner…");

    const { data, error } = await supabase.auth.signUp({ email, password });

    if (error) {
      setCloudStatus("ERROR");
      setCloudMessage(error.message);
      return;
    }

    if (data.session) {
      setCloudMessage("Owner created. Loading permanent memory…");
    } else {
      setCloudStatus("LOCAL");
      setCloudMessage("Owner created. Confirm the email once, then return here and press SIGN IN. If confirmation opens localhost, the email can still be confirmed.");
    }
  }

  async function signOut() {
    await getSupabaseBrowserClient().auth.signOut();
    setCloudReady(false);
    setWorkspaceId(null);
    setCloudStatus("LOCAL");
    setCloudMessage("Local cache active");
  }

  if (!account) return null;

  const cells = monthCells(monthCursor);
  const monthLabel = monthCursor.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const selectedEntry = journal[entryKey(account, selectedDay)];
  const accountGoal = account.stage === "EVAL" ? "MLL → PASS TARGET" : "LOSS LIMIT → BUFFER TARGET";
  const cloudLabel =
    cloudStatus === "SYNCED" ? "CLOUD SYNCED" :
    cloudStatus === "SYNCING" ? "SYNCING" :
    cloudStatus === "CONNECTING" ? "CONNECTING" :
    cloudStatus === "ERROR" ? "SYNC ERROR" :
    "LOCAL ONLY";

  const cloudBar = (
        <div className="trading-cloud-bar">
          <div className={`trading-cloud-state is-${cloudStatus.toLowerCase()}`}>
            {cloudStatus === "SYNCED" || cloudStatus === "SYNCING" ? <Cloud size={13} /> : <CloudOff size={13} />}
            <div>
              <b>{cloudLabel}</b>
              <small>{cloudMessage}</small>
            </div>
          </div>

          {user ? (
            <div className="trading-cloud-user">
              <span>{user.email ?? "JARVIS OWNER"}</span>
              <button type="button" onClick={() => void signOut()}><LogOut size={12} /> SIGN OUT</button>
            </div>
          ) : (
            <form className="trading-cloud-login" onSubmit={(event) => void signInToCloud(event)}>
              <Mail size={13} />
              <input
                type="email"
                placeholder="JARVIS CLOUD EMAIL"
                value={authEmail}
                onChange={(event) => setAuthEmail(event.target.value)}
                autoComplete="email"
              />
              <input
                type="password"
                placeholder="PASSWORD"
                value={authPassword}
                onChange={(event) => setAuthPassword(event.target.value)}
                autoComplete="current-password"
              />
              <button type="submit">SIGN IN</button>
              <button type="button" onClick={() => void createCloudOwner()}>CREATE OWNER</button>
            </form>
          )}
        </div>
  );
  const accountActions = (
          <div className="trading-account-actions">
            <select
              value={account.id}
              onChange={(event) => setSelectedId(event.target.value)}
              aria-label="Choose trading account"
            >
              {accounts.map((item) => (
                <option key={item.id} value={item.id}>{item.label} · {item.stage}</option>
              ))}
            </select>
            <button type="button" onClick={addAccount}><Plus size={13} /> ADD ACCOUNT</button>
            {account.stage === "EVAL" ? (
              <button type="button" className="is-pass" onClick={markPassed}><Trophy size={13} /> PASS → FUNDED</button>
            ) : null}
            <button type="button" className="is-danger" onClick={resetBlownAccount}><RotateCcw size={13} /> BLOWN / RESET</button>
            <button type="button" className="icon-only" onClick={deleteAccount} disabled={accounts.length === 1} aria-label="Archive account">
              <Trash2 size={13} />
            </button>
          </div>
  );
  // The trading calendar is private: it shows only while signed in to JARVIS Cloud.
  // Shown only after JARVIS Cloud sign-in AND verified workspace access, never from the browser cache alone.
  const calendarLocked = !cloudAccess;
  const dailyPnl: Record<string, number> | null = calendarLocked ? null : Object.fromEntries(
    Object.entries(journal)
      .filter(([key, entry]) => key.startsWith(phaseKey(account) + ":") && !key.endsWith(":image") && typeof entry?.pnl === "number" && Number.isFinite(entry.pnl))
      .map(([key, entry]) => [key.slice(phaseKey(account).length + 1), entry.pnl as number]),
  );
  const calendarCard = calendarLocked ? (
        <article className="trading-card trading-calendar-card">
          <div className="trading-card-head trading-calendar-head">
            <span><CalendarDays size={13} /> TRADING CALENDAR</span>
            <b>LOCKED</b>
          </div>
          <p className="account-input-note">Sign in to JARVIS Cloud (with access to your workspace) to see your trading calendar. Use JARVIS CLOUD in the Account scene. Your days and notes stay hidden until then.</p>
        </article>
  ) : (
        <article className="trading-card trading-calendar-card">
          <div className="trading-card-head trading-calendar-head">
            <span><CalendarDays size={13} /> TRADING CALENDAR</span>
            <div>
              <button
                type="button"
                onClick={() => setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() - 1, 1))}
                aria-label="Previous month"
              >
                <ChevronLeft size={14} />
              </button>
              <b>{monthLabel}</b>
              <button
                type="button"
                onClick={() => setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 1))}
                aria-label="Next month"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>

          <div className="trading-calendar-weekdays">
            {["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"].map((day) => <span key={day}>{day}</span>)}
          </div>
          <div className="trading-calendar-grid">
            {cells.map((day) => {
              const key = dateKey(day);
              const entry = journal[entryKey(account, key)];
              const inMonth = day.getMonth() === monthCursor.getMonth();
              const isSelected = key === selectedDay;
              const pnl = entry?.pnl ?? null;
              return (
                <button
                  key={key}
                  type="button"
                  className={[
                    "trading-calendar-day",
                    inMonth ? "" : "is-outside",
                    isSelected ? "is-selected" : "",
                    pnl !== null && pnl > 0 ? "is-win" : "",
                    pnl !== null && pnl < 0 ? "is-loss" : "",
                  ].filter(Boolean).join(" ")}
                  onClick={() => setSelectedDay(key)}
                >
                  <span className="day-number">{day.getDate()}</span>
                  {pnl !== null ? <strong>{pnlMoney(pnl)}</strong> : <i>—</i>}
                  {(entry?.notes.trim() || entry?.hasImage) ? (
                    <small>
                      {entry?.notes.trim() ? "NOTE" : ""}
                      {entry?.notes.trim() && entry?.hasImage ? " · " : ""}
                      {entry?.hasImage ? `IMG ×${Math.max(1, entry.imageCount ?? 1)}` : ""}
                    </small>
                  ) : null}
                </button>
              );
            })}
          </div>
          <div className="calendar-summary">
            <span>PHASE P&L <b className={totalPnl > 0 ? "positive" : totalPnl < 0 ? "negative" : ""}>{pnlMoney(totalPnl) || "$0.00"}</b></span>
            <span>TRACKED DAYS <b>{tradingDays}</b></span>
          </div>
        </article>
  );
  const inputCard = (
          <article className="trading-card account-input-card">
            <div className="trading-card-head">
              <span>ACCOUNT INPUT</span>
              <b>{cloudAccess ? "CLOUD SOURCE" : "LOCAL CACHE"}</b>
            </div>
            <div className="account-input-grid">
              <label><span>PROP FIRM</span><input value={account.firm} onChange={(event) => patchAccount({ firm: event.target.value })} /></label>
              <label><span>ACCOUNT NAME</span><input value={account.label} onChange={(event) => patchAccount({ label: event.target.value })} /></label>
              <label><span>STAGE</span>
                <select value={account.stage} onChange={(event) => patchAccount({ stage: event.target.value as AccountStage })}>
                  <option value="EVAL">EVAL</option>
                  <option value="FUNDED">FUNDED</option>
                </select>
              </label>
              <label><span>START BALANCE</span><input inputMode="decimal" value={account.startBalance} onChange={(event) => patchAccount({ startBalance: parseNumber(event.target.value, account.startBalance) })} /></label>
              <label><span>CURRENT BALANCE</span><input inputMode="decimal" value={account.currentBalance} onChange={(event) => patchAccount({ currentBalance: parseNumber(event.target.value, account.currentBalance) })} /></label>
              <label><span>LOSS LIMIT / MLL</span><input inputMode="decimal" value={account.lossLimit} onChange={(event) => patchAccount({ lossLimit: parseNumber(event.target.value, account.lossLimit) })} /></label>
              {account.stage === "EVAL" ? (
                <label><span>PROFIT TARGET</span><input inputMode="decimal" value={account.profitTarget} onChange={(event) => patchAccount({ profitTarget: parseNumber(event.target.value, account.profitTarget) })} /></label>
              ) : (
                <>
                  <label><span>BUFFER REQUIRED</span><input inputMode="decimal" value={account.fundedBuffer} onChange={(event) => patchAccount({ fundedBuffer: parseNumber(event.target.value, account.fundedBuffer) })} /></label>
                  <label><span>REQUIRED DAYS</span><input type="text" inputMode="numeric" maxLength={2} value={requiredDaysDraft} onFocus={(event) => event.currentTarget.select()} onChange={(event) => {const next=event.target.value.replace(/\D/g,"").slice(0,2);setRequiredDaysDraft(next);if(next){patchAccount({requiredTradingDays:Math.max(1,Math.min(99,Number(next)))})}}} onBlur={()=>{if(!requiredDaysDraft){setRequiredDaysDraft(String(account.requiredTradingDays||5));}}} /></label>
                  <label><span>MIN P&L / QUALIFYING DAY</span><input type="number" min={0} step={25} value={account.minimumQualifyingPnl} onFocus={(event) => event.currentTarget.select()} onChange={(event) => patchAccount({ minimumQualifyingPnl: Math.max(0, parseNumber(event.target.value, account.minimumQualifyingPnl)) })} /></label>
                  <label><span>CURRENT CYCLE PAYOUTS</span><input type="number" min={0} max={99} step={1} value={account.fundedPayoutCount} onFocus={(event) => event.currentTarget.select()} onChange={(event) => patchAccount({ fundedPayoutCount: Math.max(0, Math.min(99, Math.round(parseNumber(event.target.value, account.fundedPayoutCount)))) })} /></label>
                </>
              )}
            </div>
            <p className="account-input-note">
              {cloudAccess
                ? "Supabase is now the permanent source of truth. Changes are cached locally for speed and synced to JARVIS memory automatically."
                : "Local cache is active. Connect JARVIS Cloud above once and this account, calendar, notes and future trade images persist across deployments and devices."}
            </p>
          </article>
  );
  const journalCard = (
          <article className="trading-card day-journal-card">
            <div className="trading-card-head">
              <span><NotebookPen size={13} /> DAY JOURNAL</span>
              <b>{new Date(`${selectedDay}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</b>
            </div>
            <label className="journal-pnl">
              <span>DAY P&L</span>
              <input
                inputMode="decimal"
                placeholder="+350 or -125"
                value={draftPnl}
                onChange={(event) => setDraftPnl(event.target.value)}
              />
            </label>
            <div className="journal-review-grid">
              <label>
                <span>1. HOW DID YOU FEEL TRADING TODAY?</span>
                <textarea rows={2} placeholder="Calm, rushed, patient, distracted..." value={draftFeeling} onChange={(event) => setDraftFeeling(event.target.value)} />
              </label>
              <label>
                <span>2. TRADE MANAGEMENT?</span>
                <textarea rows={2} placeholder="How did you manage entries, stops, targets, size, and patience?" value={draftTradeManagement} onChange={(event) => setDraftTradeManagement(event.target.value)} />
              </label>
              <label>
                <span>3. ANY ERRORS?</span>
                <textarea rows={2} placeholder="Execution errors, rule breaks, hesitation, over-management..." value={draftErrors} onChange={(event) => setDraftErrors(event.target.value)} />
              </label>
              <div className="journal-rating">
                <span>4. RATE OVERALL TRADING SESSION</span>
                <div className="journal-stars" role="radiogroup" aria-label="Rate overall trading session from 1 to 5">
                  {[1,2,3,4,5].map((star) => (
                    <button
                      type="button"
                      key={star}
                      className={draftRating != null && star <= draftRating ? "is-filled" : ""}
                      aria-label={`${star} star${star === 1 ? "" : "s"}`}
                      aria-pressed={draftRating === star}
                      onClick={() => setDraftRating(star)}
                    >
                      ★
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <label className="journal-notes">
              <span>ADDITIONAL NOTES</span>
              <textarea
                placeholder="Setup, liquidity sweep, entry reason, lesson..."
                value={draftNotes}
                onChange={(event) => setDraftNotes(event.target.value)}
              />
            </label>

            <div className="journal-image-zone">
              {imageItems.length > 0 ? (
                <div className="journal-image-gallery">
                  {imageItems.map((item, index) => (
                    <div className="journal-image-tile" key={item.id}>
                      <button
                        type="button"
                        className="journal-image-open"
                        onClick={() => setActiveImage(item)}
                        aria-label={`Open trade image ${index + 1}`}
                      >
                        {item.kind === "video"
                          ? <video src={item.url} muted playsInline preload="metadata" aria-label={`Trade video ${index + 1} for ${selectedDay}`} />
                          : <img src={item.url} alt={`Trade screenshot ${index + 1} for ${selectedDay}`} />}
                        <span><Maximize2 size={12} /> {item.kind === "video" ? "PLAY" : "VIEW"}</span>
                      </button>
                      <div className="journal-image-tile-actions">
                        <small>{item.kind === "video" ? "TRADE VIDEO" : "TRADE IMG"} {index + 1}</small>
                        <button type="button" onClick={() => void downloadTradeImage(item)}><Download size={11} /> SAVE</button>
                        <button type="button" onClick={() => void deleteImage(item)}>REMOVE</button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              <label className="journal-image-upload">
                <ImagePlus size={18} />
                <span>{imageBusy ? "PROCESSING..." : imageItems.length ? "ADD MORE PICTURES OR VIDEOS" : "ADD TRADE PICTURES OR VIDEOS"}</span>
                <small>{cloudAccess ? "Pictures and videos save permanently to JARVIS Cloud" : "Stored locally until JARVIS Cloud is connected"}</small>
                <input type="file" accept="image/*,video/*" multiple onChange={(event) => void onImageChange(event)} disabled={imageBusy} />
              </label>
            </div>

            <button type="button" className="journal-save" onClick={saveJournal}>SAVE DAY</button>
            {selectedEntry?.hasImage && imageItems.length === 0 ? <small className="journal-image-state">Trade images are recorded for this day and will load when storage is available.</small> : null}
          </article>
  );
  const lightbox = (
    <>
      {activeImage && typeof document !== "undefined" ? createPortal(
        <div
          className="trading-image-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Trade image viewer"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeImageViewer();
          }}
        >
          <div className="trading-image-lightbox-inner">
            <div className="trading-image-lightbox-head">
              <div>
                <span>TRADE IMAGE</span>
                <b>{selectedDay}</b>
              </div>
              <div className="trading-image-lightbox-actions">
                <button
                  type="button"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    void downloadTradeImage(activeImage);
                  }}
                >
                  <Download size={13} /> SAVE IMAGE
                </button>
                <button
                  type="button"
                  className="trading-image-close"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    closeImageViewer();
                  }}
                  aria-label="Close image viewer"
                >
                  <X size={15} />
                </button>
              </div>
            </div>
            {activeImage.kind === "video"
              ? <video src={activeImage.url} controls autoPlay playsInline style={{ maxWidth: "100%", maxHeight: "80vh" }} aria-label={`Trade video for ${selectedDay}`} />
              : <img src={activeImage.url} alt={`Expanded trade screenshot for ${selectedDay}`} />}
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );

  if (floating) {
    const progressPct = Math.max(0, Math.min(100, progress));
    const summary = (
      <div className={fl.acct}>
        <div className={fl.acctTier1}>
          <label className={fl.acctName}>
            <span>ACCOUNT</span>
            <select value={account.id} onChange={(event) => setSelectedId(event.target.value)} aria-label="Choose trading account">
              {accounts.map((item) => (
                <option key={item.id} value={item.id}>{item.label} · {item.stage}</option>
              ))}
            </select>
          </label>
          <div className={fl.acctValue}><span>BALANCE</span><b>{money(account.currentBalance)}</b></div>
          <div className={fl.acctValue}><span>{account.stage === "EVAL" ? "TO PASS" : "BUFFER LEFT"}</span><b>{money(remaining)}</b></div>
          <div className={fl.acctValue}><span>HEADROOM</span><b>{money(Math.max(0, account.currentBalance - account.lossLimit))}</b></div>
        </div>
        <div className={fl.thinTrack} aria-label={accountGoal}>
          <span className={fl.thinFill} style={{ width: `${progressPct}%` }} />
          <span className={fl.thinMark} style={{ left: `${progressPct}%` }} />
        </div>
        <div className={fl.acctTier2}>
          <span>LOSS LIMIT <b>{money(account.lossLimit)}</b></span>
          {tier2Extra}
          <span>{account.stage === "EVAL" ? "PASS" : "BUFFER"} <b>{money(targetBalance)}</b></span>
        </div>
      </div>
    );
    const edit = (
      <div className={`trading-account-system ${fl.sceneForm}`}>
        <div className={fl.editActions}>{accountActions}</div>
        {inputCard}
        <div className={fl.editCloud}>{cloudBar}</div>
      </div>
    );
    return (
      <>
        {renderScenes?.({
          summary,
          calendar: <div className={`trading-account-system ${fl.sceneCalendar}`}>{calendarCard}</div>,
          dailyPnl,
          journal: <div className={`trading-account-system ${fl.sceneJournal}`}>{journalCard}</div>,
          edit,
          accountLabel: `${account.label} · ${account.stage}`,
        })}
        {lightbox}
      </>
    );
  }

  return (
    <section className="trading-account-system">
      <article className="trading-card trading-account-overview">
        {cloudBar}

        <div className="trading-account-toolbar">
          <div>
            <span className="trading-account-kicker">ACCOUNT DETAILS</span>
            <strong>{account.label}</strong>
            <small>{account.firm} · {account.stage} · CYCLE {account.cycle}</small>
          </div>
          {accountActions}
        </div>

        <div className="trading-account-stats">
          <div><span>START</span><b>{money(account.startBalance)}</b></div>
          <div><span>CURRENT BALANCE</span><b>{money(account.currentBalance)}</b></div>
          <div><span>LOSS LIMIT / MLL</span><b>{money(account.lossLimit)}</b></div>
          <div>
            <span>{account.stage === "EVAL" ? "PASS TARGET" : "BUFFER TARGET"}</span>
            <b>{money(targetBalance)}</b>
          </div>
          <div><span>{account.stage === "EVAL" ? "REMAINING" : "BUFFER LEFT"}</span><b>{money(remaining)}</b></div>
        </div>

        <div className="trading-account-progress">
          <div className="progress-labels">
            <span><em>MLL</em>{money(account.lossLimit)}</span>
            <strong>{accountGoal}</strong>
            <span className="align-right"><em>TARGET</em>{money(targetBalance)}</span>
          </div>
          <div className="account-progress-track" aria-label={accountGoal}>
            <span className="account-progress-danger" />
            <span className="account-progress-fill" style={{ width: `${progress}%` }} />
            <span className="account-progress-marker" style={{ left: `${progress}%` }} />
          </div>
          <div className="progress-foot">
            <span>HEADROOM <b>{money(Math.max(0, account.currentBalance - account.lossLimit))}</b></span>
            <span>BALANCE <b>{money(account.currentBalance)}</b></span>
            <span>REMAINING <b>{money(remaining)}</b></span>
          </div>
        </div>

        {account.stage === "FUNDED" ? (
          <div className="funded-days-progress">
            <div><span>QUALIFYING DAYS · {money(account.minimumQualifyingPnl)} MIN</span><b>{qualifyingDays} / {account.requiredTradingDays}</b></div>
            <div className="funded-days-track"><span style={{ width: `${dayProgress}%` }} /></div>
          </div>
        ) : null}
      </article>

      <div className="trading-account-grid">
        {calendarCard}

        <div className="trading-account-side">
          {inputCard}

          {journalCard}
        </div>
      </div>

      {lightbox}
    </section>
  );
}
