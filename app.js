// Family Board phone app — P1: sign in, board, notes.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = "https://nczdujvoooyvckectjue.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_apPREG2GuNpBozWZcG8BCQ_P1OYtx-O"; // public by design; data is protected by sign-in rules
const db = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (v) => "$" + Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const localISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysUntil = (iso) => Math.round((new Date(iso + "T12:00:00") - new Date(localISO() + "T12:00:00")) / 86400000);
const fmtDate = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

let me = null;        // auth user
let member = null;    // members row
let people = {};      // id -> member

// ---------- auth ----------
$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("loginErr").textContent = "";
  const { error } = await db.auth.signInWithPassword({ email: $("email").value.trim(), password: $("password").value });
  if (error) $("loginErr").textContent = error.message === "Invalid login credentials" ? "That email or password didn't work." : error.message;
});
$("signOut").addEventListener("click", () => db.auth.signOut());

db.auth.onAuthStateChange((_evt, session) => {
  if (session?.user) start(session.user); else showLogin();
});

function showLogin() {
  me = null;
  $("setpw").classList.add("hidden");
  $("app").classList.add("hidden");
  $("login").classList.remove("hidden");
}

async function start(user) {
  if (me?.id === user.id) return;
  me = user;
  const { data: rows } = await db.from("members").select("id,display_name,color,role,cashtag,bill_manager,avatar_path,must_change_password,phone,linked_with").order("created_at");
  people = Object.fromEntries((rows || []).map((r) => [r.id, r]));
  member = people[user.id];
  if (member?.role === "display") {
    await db.auth.signOut();
    $("loginErr").textContent = "That's the TV's account. Sign in with your own.";
    return;
  }
  $("login").classList.add("hidden");
  if (member?.must_change_password) {
    $("setpw").classList.remove("hidden");
    $("app").classList.add("hidden");
    return;
  }
  $("setpw").classList.add("hidden");
  $("app").classList.remove("hidden");
  playWalletIntro();
  $("hello").textContent = `Hi, ${member?.display_name ?? "there"}`;
  $("today").textContent = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  paintBoardName().catch(() => {});
  await paintAvatar($("me"), member);
  fillProfile();
  paintPush().catch(() => {});
  fillRemindHour().catch(() => {});
  bizToolsReady = loadBizTools().catch(() => {});
  paintCal().catch(() => {});
  paintBank().catch(() => {});
  paintLinks();
  $("meEmail").textContent = user.email;
  paintAvatar($("meSmall"), member);
  $("meLine").textContent = `${member?.display_name ?? ""} · ${user.email}`;
  $("meRole").textContent = member?.role === "admin" ? "Admin" : member?.bill_manager ? "Bill manager" : "Family member";
  fillNoteTo();
  loadBoard();
  loadNotes();
}

// ---------- P49: the board's name (shown on the TVs and at the top here; the admin changes it) ----------
async function paintBoardName() {
  const { data } = await db.from("settings").select("value").eq("key", "board_name").maybeSingle();
  const name = typeof data?.value === "string" && data.value.trim() ? data.value.trim() : "Family Billboard";
  document.title = name;
  $("today").textContent = name + " · " + new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  if ($("boardName")) $("boardName").value = name;
  $("boardNameBox")?.classList.toggle("hidden", member?.role !== "admin");
}
$("boardNameSave").addEventListener("click", async () => {
  const name = $("boardName").value.trim().slice(0, 40);
  if (!name) return ($("boardNameErr").textContent = "Type a name first.");
  const { error } = await db.from("settings").upsert({ key: "board_name", value: name }, { onConflict: "key" });
  $("boardNameErr").textContent = error ? "Couldn't save: " + error.message : "Saved ✓ - the TVs show it at their next refresh (or press OK on a TV).";
  if (!error) paintBoardName();
});

// ---------- P48: the wallet video when the app opens (once per opening) ----------
// Phones only allow sound after a tap, so if it can't start with sound it waits on the first frame
// with "Tap to open". Skip in the corner; Me > Settings > Opening animation turns it off.
function playWalletIntro() {
  const el = $("intro"), v = $("introVid");
  if (!el || !v || localStorage.getItem("fbIntroOff") === "1" || sessionStorage.getItem("fbIntro")
      || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  sessionStorage.setItem("fbIntro", "1");
  let finished = false;
  const done = () => {
    if (finished) return;
    finished = true;
    v.pause();
    el.classList.add("gone");
    setTimeout(() => { el.classList.add("hidden"); el.classList.remove("gone"); }, 500);
  };
  el.classList.remove("hidden");
  if (!v.getAttribute("src")) { v.src = "intro.mp4"; v.preload = "auto"; v.load(); }  // only fetched when it plays
  v.muted = false;
  v.onended = done;
  v.onerror = done;
  $("introSkip").onclick = (e) => { e.stopPropagation(); done(); };
  // P89: turn it off for good on this phone right from the animation (Settings > Opening animation turns it back on)
  $("introNever").onclick = (e) => {
    e.stopPropagation();
    localStorage.setItem("fbIntroOff", "1");
    if ($("introOn")) $("introOn").checked = false;
    done();
  };
  setTimeout(() => { if (v.paused && $("introTap").classList.contains("hidden")) done(); }, 15000);
  v.play().catch(() => {
    $("introTap").classList.remove("hidden");
    el.onclick = () => {
      el.onclick = null;
      $("introTap").classList.add("hidden");
      v.play().catch(done);
    };
  });
}
$("introOn").checked = localStorage.getItem("fbIntroOff") !== "1";
$("introOn").addEventListener("change", () => localStorage.setItem("fbIntroOff", $("introOn").checked ? "0" : "1"));

// ---------- first sign-in password (P4) ----------
$("setpwForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("setpwErr").textContent = "";
  const a = $("newpw1").value, b = $("newpw2").value;
  if (a.length < 8) return ($("setpwErr").textContent = "Use at least 8 characters.");
  if (a !== b) return ($("setpwErr").textContent = "Those two don't match.");
  const { error } = await db.auth.updateUser({ password: a });
  if (error) return ($("setpwErr").textContent = error.message.includes("different") ? "Pick a password different from the temporary one." : "Couldn't save: " + error.message);
  await db.from("members").update({ must_change_password: false }).eq("id", me.id);
  member.must_change_password = false;
  $("newpw1").value = ""; $("newpw2").value = "";
  const u = me; me = null; start(u);
});

// ---------- P70: Look & colors (saved on this phone) ----------
const THEMES = [   // P75: real leather photos (leather_*.jpg); brown is the standard
  { id: "leather", name: "Brown", bg: "#5E3A21", img: "leather_brown.jpg", text: "#F6EAD3", bar: "#3E2414" },
  { id: "leather-chocolate", name: "Chocolate", bg: "#2A1E16", img: "leather_chocolate.jpg", text: "#F3E8DA", bar: "#251A12" },
  { id: "leather-tan", name: "Saddle tan", bg: "#8E5C2F", img: "leather_tan.jpg", text: "#FFF6E6", bar: "#5A3517" },
  { id: "leather-black", name: "Black", bg: "#2A2624", img: "leather_black.jpg", text: "#F1EBE3", bar: "#151312" },
  { id: "leather-navy", name: "Navy", bg: "#22324F", img: "leather_navy.jpg", text: "#EAF0FA", bar: "#111B2E" },
  { id: "leather-red", name: "Maroon", bg: "#6E2420", img: "leather_maroon.jpg", text: "#F8E6DC", bar: "#451210" },
  { id: "leather-green", name: "Green", bg: "#24462E", img: "leather_green.jpg", text: "#EAF3E4", bar: "#15291B" },
];
function applyTheme(id) {
  const t = THEMES.find((x) => x.id === id) || THEMES[0];
  document.body.dataset.theme = t.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.bar || t.bg);
  if ($("lookLine")) $("lookLine").textContent = t.name;
  if ($("themes")) {
    $("themes").innerHTML = THEMES.map((x) => `<button type="button" class="themebtn${x.id === t.id ? " on" : ""}" data-theme="${x.id}" style="background:${x.bg};color:${x.text}">
      <i style="display:block;height:34px;border-radius:8px;background:url('${x.img}') center/cover"></i>${esc(x.name)}${x.id === t.id ? " ✓" : ""}</button>`).join("");
    $("themes").querySelectorAll("[data-theme]").forEach((b) => b.addEventListener("click", () => {
      try { localStorage.setItem("fbTheme", b.dataset.theme); } catch { /* private mode */ }
      applyTheme(b.dataset.theme);
    }));
  }
}
applyTheme((() => { try { return localStorage.getItem("fbTheme"); } catch { return null; } })());

// ---------- tabs ----------
document.querySelectorAll("nav button[data-tab]").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll("nav button[data-tab]").forEach((x) => x.classList.toggle("on", x === b));
    ["board", "bills", "notes", "wallet", "me"].forEach((t) => $("tab-" + t).classList.toggle("hidden", t !== b.dataset.tab));
    if (b.dataset.tab === "board") { fromWallet = false; loadBoard(); }
    if (b.dataset.tab === "wallet") showWallet();
    if (b.dataset.tab === "notes") loadNotes();
    if (b.dataset.tab === "bills") loadBills();
  })
);
// P67: your photo (top right) opens Profile & settings; the Me tab became the Wallet
$("me").addEventListener("click", () => {
  document.querySelectorAll("nav button[data-tab]").forEach((x) => x.classList.remove("on"));
  ["board", "bills", "notes", "wallet", "me"].forEach((t) => $("tab-" + t).classList.toggle("hidden", t !== "me"));
  window.scrollTo(0, 0);
});
$("meBack").addEventListener("click", () => document.querySelector('nav button[data-tab="board"]').click());
$("navReceipt").addEventListener("click", () => { fromWallet = false; receiptPicker.click(); });   // P60
// P59: keep the menu bar in sight - phone browsers can cover a bottom bar with their own toolbar until you scroll.
// Lift it by the hidden part of the screen (but not above the keyboard while typing).
function placeNav() {
  const vv = window.visualViewport, nav = document.querySelector("nav");
  if (!vv || !nav) return;
  const gap = Math.round(window.innerHeight - vv.height - vv.offsetTop);
  nav.style.bottom = gap > 0 && gap < 140 ? gap + "px" : "0px";
}
window.visualViewport?.addEventListener("resize", placeNav);
window.visualViewport?.addEventListener("scroll", placeNav);
window.addEventListener("load", placeNav);
placeNav();

// ---------- P67: Wallet tab - my money, receipts, tax report, photos ----------
// Its pages open in the Home area (as before); "Back" on them comes back here instead of Home.
let fromWallet = false;
const WICON = {
  spend: '<svg viewBox="0 0 24 24" fill="none" stroke="#7FD69A" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-9-9v9z"/><path d="M14 3.2A9 9 0 0 1 20.8 10H14z"/></svg>',
  rcpt: '<svg viewBox="0 0 24 24" fill="none" stroke="#8FB4FA" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>',
  tax: '<svg viewBox="0 0 24 24" fill="none" stroke="#F19A9C" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M10 13h6M10 17h6"/></svg>',
  biz: '<svg viewBox="0 0 24 24" fill="none" stroke="#F2C14E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/><path d="M3 12h18"/></svg>',
  photo: '<svg viewBox="0 0 24 24" fill="none" stroke="#B9A8F5" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-8 8"/></svg>',
};
async function showWallet() {
  fromWallet = false;
  await bizToolsReady;
  document.querySelectorAll("nav button[data-tab]").forEach((x) => x.classList.toggle("on", x.dataset.tab === "wallet"));
  ["board", "bills", "notes", "wallet", "me"].forEach((t) => $("tab-" + t).classList.toggle("hidden", t !== "wallet"));
  window.scrollTo(0, 0);
  $("walletPage").innerHTML = `<h2>My wallet</h2>
    <div class="wmoney" id="wMoney"><div class="sub" style="margin:0;color:#7FD69A;font-weight:700;letter-spacing:1px">BANK</div>
      <div class="big" id="wTotal" style="font-size:28px">…</div><div class="sub" style="margin:0" id="wAccts">Checking your accounts…</div></div>
    <div class="wtiles">
      <button class="wtile" data-w="spend">${WICON.spend}<b>Spending</b><span>Categories, budgets, stores</span></button>
      <button class="wtile" data-w="rcpt">${WICON.rcpt}<b>My receipts</b><span id="wRc">Saved receipts</span></button>
      ${bizTools ? `<button class="wtile" data-w="tax">${WICON.tax}<b>Tax report</b><span>Business totals + CSV</span></button>
      <button class="wtile" data-w="biz">${WICON.biz}<b>My businesses</b><span>Tax categories</span></button>` : ""}
      <button class="wtile idwin" data-w="photo" aria-label="Photo album"><span class="idframe"><span class="idphoto" id="wPhoto"></span><span class="idglare"></span><span class="idnotch"></span></span>
        <span class="idlabel"><b>Photo album</b><span id="wPhCount">Family photos</span></span></button>
    </div>
    <p class="sub center" style="margin-top:16px">Profile, notifications and bank links: tap your photo at the top.</p>`;
  const open = (fn) => async () => { fromWallet = true; showBoardTab(); await fn(); };
  const act = {
    spend: () => openSpending(0),
    rcpt: () => openReceiptInbox(),
    tax: async () => { await ensureSpendData(); return openTaxReport(); },
    biz: async () => { await ensureSpendData(); return openBusinesses(); },
    photo: () => openAllPhotos(),
  };
  $("walletPage").querySelectorAll("[data-w]").forEach((b) => b.addEventListener("click", open(act[b.dataset.w])));
  const [{ data }, { count }] = await Promise.all([
    db.from("bank_accounts").select("id,org_name,name,balance,available,balance_date,owner_id,co_owner_id").eq("hidden", false).order("org_name"),
    db.from("receipt_inbox").select("id", { count: "exact", head: true }).eq("status", "waiting").in("owner_id", [me.id, member?.linked_with].filter(Boolean)),
  ]);
  if ($("wRc") && count) $("wRc").textContent = `${count} waiting to match`;
  fillWalletPhoto().catch(() => {});
  if (!$("wTotal")) return;
  if (!data?.length) {
    $("wTotal").textContent = "No bank linked";
    $("wAccts").textContent = "Tap your photo at the top > Banking to link one (view only).";
    return;
  }
  // P91: my own accounts up front; the family's behind a button
  const mineA = data.filter(myAcct), famA = data.filter((a) => !myAcct(a));
  $("wTotal").textContent = mineA.length ? money(mineA.reduce((t, a) => t + Number(a.balance || 0), 0)) : "—";
  $("wAccts").textContent = mineA.length ? `My ${mineA.length} account${mineA.length === 1 ? "" : "s"} · tap to see them` : "No accounts of your own linked";
  $("wMoney").addEventListener("click", open(() => openBankList(data)));
  if (famA.length) {
    const fb = document.createElement("button");
    fb.className = "stitchbtn wide";   // P93: stitched leather like the other wallet tiles
    fb.innerHTML = `<span>👪 Family's accounts (${famA.length})</span><span class="chev">›</span>`;
    fb.addEventListener("click", open(() => openBankList(data, true)));
    $("wMoney").insertAdjacentElement("afterend", fb);
  }
}

// P82: the album button is a clear ID window with the newest family photo showing through
async function fillWalletPhoto() {
  const { data, count } = await db.from("photos").select("path,thumb_path,kind", { count: "exact" }).eq("purpose", "family")
    .order("created_at", { ascending: false }).limit(6);
  if ($("wPhCount")) $("wPhCount").textContent = count ? `${count} photos & videos ›` : "No photos yet - tap to add ›";
  const pick = (data || []).find((r) => r.kind !== "video") || (data || []).find((r) => r.thumb_path);
  if (!pick) return;
  const urls = await signPhotos([pick]);
  const url = pick.kind === "video" ? urls[pick.thumb_path] : urls[pick.path];
  if (url && $("wPhoto")) $("wPhoto").style.backgroundImage = `url("${url}")`;
}

// ---------- P87: turn a bank charge into a repeating bill or a budget ----------
const chargeLookup = new Map();
document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-cact]");
  if (!a) return;
  e.preventDefault();
  e.stopPropagation();
  chargeActions(chargeLookup.get(a.dataset.cact));
}, true);
function storeName(t) {
  const p = String(t.payee || "").trim();
  if (p) return p.slice(0, 40);
  return merchantKey(t).replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 40) || "Bill";
}
async function chargeActions(t) {
  if (!t) return;
  try { await ensureSpendData(); } catch { /* categories just start at Other */ }
  const st = spendState, budgets = st.budgets || {};
  const cat0 = st.ctx ? spendCategory(t, st.ctx) : "Other";
  const amt = Math.abs(Number(t.amount));
  const name = storeName(t);
  const d = t.posted ? new Date(t.posted) : new Date();
  const nextDue = localISO(new Date(d.getFullYear(), d.getMonth() + 1, Math.min(d.getDate(), 28)));
  const cats = SPEND_ALL.filter((c) => !["Money in", "Transfers & Cash App", "Not spending"].includes(c));
  const sugg = (c) => String(Math.ceil((Number(budgets[c] || 0) + amt) * 100) / 100);
  document.getElementById("cactSheet")?.remove();
  const bg = document.createElement("div");
  bg.id = "cactSheet";
  bg.className = "sheetbg";
  bg.innerHTML = `<div class="sheet">
    <div class="row"><div class="grow"><div class="name">${esc(name)}</div><div class="sub" style="margin:0">${money(amt)} · ${esc(fmtDate(localISO(d)))}</div></div>
      <button class="chip" id="cactX" style="border:0;min-height:40px;padding:0 14px">✕</button></div>
    <h3 style="margin:18px 0 6px">Make it a repeating bill</h3>
    <div class="sub">Opens the bill form already filled in (monthly, next due ${esc(fmtDate(nextDue))}) - check it and save.</div>
    <button class="btn" id="cactMine">My bill</button>
    ${canManage() ? `<button class="btn ghost" id="cactHouse">Household bill (split with the family)</button>` : ""}
    <h3 style="margin:22px 0 6px">Add it to a budget</h3>
    <label for="cactCat" style="margin-top:4px">Category</label>
    <select id="cactCat">${cats.map((c) => `<option ${c === cat0 ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
    <label for="cactAmt">Monthly budget</label>
    <input id="cactAmt" inputmode="decimal" value="${esc(sugg(cat0))}">
    <div class="sub" id="cactNow"></div>
    <button class="btn" id="cactBud">Save the budget</button>
    <div class="err" id="cactErr"></div></div>`;
  document.body.appendChild(bg);
  const close = () => bg.remove();
  const paintNow = () => {
    const c = $("cactCat").value;
    $("cactNow").textContent = budgets[c] !== undefined ? `Your ${c} budget now: ${money(budgets[c])} - this adds ${money(amt)}.` : `No ${c} budget yet - this starts one at ${money(amt)}.`;
  };
  paintNow();
  bg.addEventListener("click", (e) => { if (e.target === bg) close(); });
  $("cactX").addEventListener("click", close);
  $("cactCat").addEventListener("change", () => { $("cactAmt").value = sugg($("cactCat").value); paintNow(); });
  const toBill = (bill) => {
    close();
    fromWallet = false;
    document.querySelectorAll("nav button[data-tab]").forEach((x) => x.classList.toggle("on", x.dataset.tab === "bills"));
    ["board", "bills", "notes", "wallet", "me"].forEach((tb) => $("tab-" + tb).classList.toggle("hidden", tb !== "bills"));
    openEditor(bill, []);
    window.scrollTo(0, 0);
  };
  $("cactMine").addEventListener("click", () => toBill({ owner_id: me.id, show_on_board: true, name, amount: amt, due_date: nextDue, repeat_kind: "monthly" }));
  $("cactHouse")?.addEventListener("click", () => toBill({ name, amount: amt, due_date: nextDue, repeat_kind: "monthly" }));
  $("cactBud").addEventListener("click", async () => {
    const c = $("cactCat").value, n = Number(String($("cactAmt").value).replace(/[$,\s]/g, ""));
    if (!(n > 0)) return ($("cactErr").textContent = "Type the monthly amount.");
    $("cactBud").disabled = true;
    const { error } = await db.from("bank_budgets").upsert({ member_id: me.id, category: c, amount: Math.round(n * 100) / 100, updated_at: new Date().toISOString() }, { onConflict: "member_id,category" });
    $("cactBud").disabled = false;
    if (error) return ($("cactErr").textContent = "Couldn't save: " + error.message);
    budgets[c] = Math.round(n * 100) / 100;
    $("cactErr").style.color = "var(--paid)";
    $("cactErr").textContent = `✓ ${c} budget is now ${money(budgets[c])} a month.`;
    setTimeout(close, 1400);
  });
}

let billPocketOpen = false;   // P90: household bills pocket stays as it was while the app is open

// ---------- board ----------
async function loadBoard() {   // P67: "Back" from a page opened in the Wallet returns to the Wallet
  if (fromWallet) return showWallet();
  return loadBoardPage();
}
async function loadBoardPage() {
  const today = localISO();
  const monthStart = today.slice(0, 8) + "01";
  const n = new Date(); const next = new Date(n.getFullYear(), n.getMonth() + 1, 1);
  const nextMonth = localISO(next);
  const in7 = localISO(new Date(Date.now() + 7 * 86400000));
  // P20: your bills = everything unpaid due in the next 30 days (past due included) + what you paid in the last 30 days
  const in30 = localISO(new Date(Date.now() + 30 * 86400000));
  const ago30 = localISO(new Date(Date.now() - 30 * 86400000));
  const windowFilter = `paid.eq.false,due_date.gte.${ago30}`;

  const [shares, mine, toConfirm, events] = await Promise.all([
    db.from("bill_share_amounts").select("id,bill_id,bill_name,bill_amount,share_amount,paid,paid_method,confirmed,due_date,member_id").eq("member_id", me.id)
      .lte("due_date", in30).or(windowFilter).order("due_date"),
    db.from("bills").select("id,name,amount,due_date,paid,show_on_board,logo_url,website,repeat_kind,repeat_days,full_images,admin_id,pay_url,account_number,autopay,pay_note,priority").eq("owner_id", me.id)
      .lte("due_date", in30).or(windowFilter).order("due_date"),
    canManage()
      ? db.from("bill_share_amounts").select("id,bill_name,share_amount,paid_method,paid_on,due_date,member_id").eq("paid", true).eq("confirmed", false).neq("member_id", me.id).order("due_date")
      : Promise.resolve({ data: [] }),
    db.from("events").select("id,title,kind,starts_at,ends_at,all_day,member_id,notes,source").lte("starts_at", in7 + "T23:59:59")
      .or(`starts_at.gte.${today},ends_at.gte.${today}`).order("starts_at").limit(30),
  ]);
  const { data: others } = await db.from("bills").select("id,name,amount,due_date,owner_id,admin_id,logo_url,website,full_images,pay_url,account_number,autopay,pay_note")
    .not("owner_id", "is", null).neq("owner_id", me.id).eq("paid", false).lte("due_date", in7).order("due_date");
  helpBills = (others || []).filter((b) => people[b.owner_id]);
  // logos + repeat info for the household bills behind my shares
  const billIds = [...new Set((shares.data || []).map((s) => s.bill_id))];
  const { data: shareBills } = billIds.length
    ? await db.from("bills").select("id,amount,paid,logo_url,website,repeat_kind,repeat_days,full_images,admin_id,pay_url,account_number,autopay,pay_note,priority").in("id", billIds)
    : { data: [] };
  const billInfo = Object.fromEntries((shareBills || []).map((b) => [b.id, b]));
  // P35: everyone's shares on those bills, so the person being paid sees how much has come in
  const { data: allShares } = billIds.length
    ? await db.from("bill_share_amounts").select("bill_id,share_amount,paid").in("bill_id", billIds)
    : { data: [] };
  const collected = {};
  (allShares || []).forEach((x) => { if (x.paid) collected[x.bill_id] = (collected[x.bill_id] || 0) + Number(x.share_amount || 0); });
  const payeeIsMe = (info) => { const p = payeeFor(info); return !!p && (p.id === me.id || member?.linked_with === p.id); };

  const waiting = toConfirm.data || [];
  const items = [
    ...(shares.data || []).map((s) => ({ shareId: s.id, billId: s.bill_id, name: s.bill_name, amount: Number(s.share_amount), billAmount: Number(s.bill_amount),
      paid: s.paid, method: s.paid_method, confirmed: s.confirmed, due: s.due_date, kind: "household", info: billInfo[s.bill_id] || {},
      billPaid: !!billInfo[s.bill_id]?.paid, payeeMe: payeeIsMe(billInfo[s.bill_id]), collected: collected[s.bill_id] || 0 })),
    ...(mine.data || []).map((b) => ({ personalId: b.id, bill: b, name: b.name, amount: Number(b.amount), paid: b.paid, due: b.due_date,
      kind: b.show_on_board ? "personal" : "private", info: b })),
  ].sort((a, b) => a.due.localeCompare(b.due));
  // P35: a share being paid isn't the bill being paid. The bill administrator keeps the card
  // until they mark the bill itself paid (to the company).
  const keepForBill = (i) => i.kind === "household" && i.paid && i.payeeMe && !i.billPaid && canManage();
  const open = items.filter((i) => !i.paid || keepForBill(i));
  const owe = open.filter((i) => !i.paid);
  const left = owe.reduce((t, i) => t + i.amount, 0);
  const late = owe.filter((i) => daysUntil(i.due) < 0).reduce((t, i) => t + i.amount, 0);

  let html = `<div class="tiles">
      <div class="tile"><div class="sub">Left to pay · next 30 days</div><div class="tnum">${money(left)}</div></div>
      <div class="tile ${late ? "tile-late" : ""}"><div class="sub">${late ? "Past due" : "Past due"}</div><div class="tnum">${money(late)}</div></div>
    </div><div id="bankStrip"></div><div id="bankSugs"></div>`;

  // ---- wallet: my unpaid bills as stacked cards, oldest first ----
  // P34: late + current copies of the same bill share one card (oldest first, total owed)
  const groupsByKey = {};
  for (const i of open) (groupsByKey[groupKey(i)] ??= []).push(i);
  const heads = Object.values(groupsByKey).map((g) => { g.sort((a, b) => a.due.localeCompare(b.due)); g[0].group = g; return g[0]; })
    .sort((a, b) => a.due.localeCompare(b.due));
  const cards = heads.slice(0, 8).reverse(); // most urgent ends up in front
  if (cards.length) {
    // P79: the cards sit in a leather pocket - only their tops show; a tap pulls one up out of the pocket
    const step = 58, pocket = Math.max(cards.length * step, 172);
    html += `<div class="wallet" data-pocket="${pocket}" style="height:${pocket + 80}px">` + cards.map((i, k) => walletCard(i, k, step, pocket - (cards.length - k) * step)).join("")
      + `<div class="wpocket" style="top:${pocket}px"><span>Tap a card to pull it out · tap it again to pay</span></div></div>`;
    if (heads.length > cards.length) html += `<p class="sub center">+ ${heads.length - cards.length} more on the Bills tab</p>`;
  } else {
    html += `<div class="card center" style="padding:26px 16px"><div class="big" style="font-size:22px">All paid up ✓</div><div class="sub">Nothing due in the next 30 days.</div></div>`;
  }
  const paidItems = items.filter((i) => i.paid && !keepForBill(i));
  if (paidItems.length) html += `<details class="paidlist"><summary class="sub">Paid in the last 30 days (${paidItems.length})</summary>${paidItems.map(itemRow).join("")}</details>`;

  if (waiting.length) {
    html += `<h2>Waiting for you to confirm</h2>`;
    html += waiting.map((w) => {
      const p = people[w.member_id];
      return `<div class="card row"><div class="grow"><div class="name">${esc(p?.display_name ?? "Someone")} · ${esc(w.bill_name)}</div>
        <div class="sub">${money(w.share_amount)} · ${esc(methodLabel(w.paid_method))}${w.paid_on ? " · " + fmtDate(w.paid_on) : ""}</div></div>
        <button class="btn" data-confirm="${w.id}" style="width:auto;min-height:44px;margin:0;padding:0 18px">Confirm ✓</button></div>`;
    }).join("");
  }

  if (helpBills.length) {
    html += `<h2>Could use a hand</h2>`;
    html += helpBills.map((b) => {
      const d = daysUntil(b.due_date);
      const who = people[b.owner_id];
      const when = d < 0 ? `${-d} day${d === -1 ? "" : "s"} overdue` : d === 0 ? "due today" : `due in ${d} day${d === 1 ? "" : "s"}`;
      return `<div class="card row" data-help="${b.id}" style="cursor:pointer">${logoTile(b)}
        <div class="grow"><div class="name">${esc(who.display_name)} · ${esc(b.name)}</div>
        <div class="sub ${d < 0 ? "late" : "soon"}">${when}</div></div><div class="amt">${money(b.amount)}</div></div>`;
    }).join("");
  }
  html += weekStrip(events.data || [], open, today);

  html += `<div id="rcNudge"></div>`;   // P60: receipts waiting
  html += `<div class="card row" data-allph="1" style="cursor:pointer;margin-top:14px;padding:12px 14px">
      <div class="dicon" style="width:46px;height:46px;border-radius:23px;background:rgba(255,255,255,.08);display:flex;align-items:center;justify-content:center;font-size:22px">📷</div>
      <div class="grow"><div style="font-weight:700">Photo album</div><div class="sub" style="margin:0" id="homePhotos">Family photos</div></div>
      <a href="#" data-addph="1" class="hlink" style="margin-right:6px">+ Add</a><span style="font-size:24px;color:#8A919E">›</span></div>`;

  $("tab-board").innerHTML = html;
  boardItems = items;
  walletFront = null;
  fillHomePhotos();
  fillBankBox().catch(() => {});
  fillBankSuggestions().catch(() => {});
  fillReceiptNudge().catch(() => {});
}

// ---- wallet cards (P12) ----
let walletFront = null;
const CARD_COLORS = [["#0C447C", "#E6F1FB", "#B5D4F4"], ["#2C2C2A", "#F1EFE8", "#B4B2A9"], ["#085041", "#E1F5EE", "#9FE1CB"],
  ["#3C3489", "#EEEDFE", "#CECBF6"], ["#633806", "#FAEEDA", "#FAC775"], ["#72243E", "#FBEAF0", "#F4C0D1"]];
// P69: the color means something - red late, amber due within 3 days, grey autopay, blue coming up
function cardColors(i) {
  const d = daysUntil(i.due);
  if (!i.paid && d < 0) return ["#A32D2D", "#FCEBEB", "#F7C1C1"];
  if (i.info?.autopay) return ["#3A3F48", "#E6E8EC", "#B9BFC9"];
  if (!i.paid && d <= 3) return ["#8A5A0B", "#FDF1DC", "#F5D49A"];
  return CARD_COLORS[0];
}
// P34: same bill = same name (and same owner for personal bills)
function groupKey(i) {
  return (i.kind === "household" ? "h:" : "p:" + (i.bill?.owner_id ?? me.id) + ":") + String(i.name || "").trim().toLowerCase();
}
function walletCard(i, k, step, top) {
  const [bg, fg, soft] = cardColors(i);
  const key = i.shareId ? "s:" + i.shareId : "p:" + i.personalId;
  const logo = i.info.logo_url
    ? `<div class="wlogo" style="background-image:url('${esc(i.info.logo_url)}')"></div>`
    : `<div class="wlogo" style="background-color:${fg};color:${bg}">${esc(i.name.slice(0, 1).toUpperCase())}</div>`;
  const sub = [i.kind === "household" ? "Household" : i.kind === "private" ? "🔒 Private" : "Personal", repeatLabel(i.info), i.info?.autopay ? "Autopay" : "", i.info?.priority === "must" ? "Must have" : i.info?.priority === "want" ? "Want" : ""].filter(Boolean).join(" · ");
  const many = i.group && i.group.length > 1;
  let pill = i.kind === "household" ? `Total due ${money(i.billAmount)}` : "Tap to mark paid";
  if (i.kind === "household" && i.paid) pill = "Bill not paid yet";
  if (many) pill = `${i.group.length} unpaid · total ${money(i.group.reduce((t, x) => t + x.amount, 0))}`;
  return `<div class="wcard" data-card="${key}" data-k="${k}" style="top:${top}px;z-index:${k + 1};background:${bg};color:${fg}">
    <div class="row">${logo}<div class="grow"><div class="name">${esc(i.name)}</div><div style="font-size:12px;color:${soft}">${esc(sub)}</div></div></div>
    <div class="wamt">${money(many ? i.group.reduce((t, x) => t + x.amount, 0) : i.amount)}${i.kind === "household" ? `<span style="font-size:12px;font-weight:600;color:${soft}"> ${many ? "you owe" : i.paid ? "your share · paid ✓" : "your share"}</span>` : ""}</div>
    ${i.kind === "household" && i.payeeMe ? `<div style="font-size:12px;color:${soft};margin-top:-2px">Collected ${money(i.collected)} of ${money(i.billAmount)}</div>` : ""}
    <div class="row" style="justify-content:space-between;margin-top:6px"><span style="font-size:13px">${esc(dueLabel(i.due))}</span>
      <span class="wpill" style="background:${fg};color:${bg}">${esc(pill)}</span></div></div>`;
}
function bringForward(el) {   // P79: pull this card all the way up out of the pocket; the other tabs close up below it
  const wrap = el.closest(".wallet"), step = 58;
  const cardsEls = [...wrap.querySelectorAll(".wcard")], n = cardsEls.length;
  const others = cardsEls.filter((c) => c !== el).sort((a, b) => a.dataset.k - b.dataset.k);
  const P = (n - 1) * step + 184;   // where the pocket sits now
  wrap.style.height = P + 80 + "px";
  wrap.querySelector(".wpocket").style.top = P + "px";
  others.forEach((c, j) => { c.style.top = P - (n - 1 - j) * step + "px"; c.style.zIndex = j + 1; c.classList.remove("out"); });
  el.style.top = P - (n - 1) * step - 180 + "px";
  el.style.zIndex = n + 1;
  el.classList.add("out");
  walletFront = el.dataset.card;
  // P86: then glide the page so the pulled-out card is fully on screen (between the top band and the bottom bar)
  setTimeout(() => {
    const r = el.getBoundingClientRect();
    const top = (document.querySelector("header")?.getBoundingClientRect().bottom ?? 0) + 10;
    const bottom = (document.querySelector("nav")?.getBoundingClientRect().top ?? window.innerHeight) - 10;
    let dy = 0;
    if (r.top < top) dy = r.top - top;
    else if (r.bottom > bottom) dy = Math.min(r.bottom - bottom, r.top - top);
    if (dy) window.scrollBy({ top: dy, behavior: "smooth" });
  }, 280);
}

// ---- this week (P12): events + my due dates ----
function weekStrip(events, open, today) {
  const days = [...Array(7)].map((_, k) => localISO(new Date(new Date(today + "T12:00:00").getTime() + k * 86400000)));
  const evDay = (e) => localISO(new Date(e.starts_at));
  const evEnd = (e) => localISO(new Date(e.ends_at || e.starts_at));
  const list = [];
  for (const e of events) {
    if (evEnd(e) < today) continue;
    const p = people[e.member_id];
    const when = e.all_day ? fmtShort(evDay(e)) : fmtShort(evDay(e)) + " " + new Date(e.starts_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(":00", "").toLowerCase();
    list.push({ day: evDay(e) < today ? today : evDay(e), color: p?.color ?? "#8A919E", ev: e,
      text: `${p?.display_name ?? "Someone"}${e.kind === "away" ? " away" : ""} · ${e.title}`, when });
  }
  for (const i of open) if (i.due >= today && i.due <= days[6]) list.push({ day: i.due, color: "#F2C14E", text: `${i.name} due`, when: fmtShort(i.due), billId: i.billId || i.personalId });
  list.sort((a, b) => a.day.localeCompare(b.day));
  weekEvents = list.filter((x) => x.ev).map((x) => x.ev);
  let h = `<h2 class="row" style="justify-content:space-between">This week <span><a href="#" data-allev="1" style="color:var(--accent);text-transform:none;letter-spacing:0;font-weight:600;margin-right:14px">See all</a><a href="#" data-addev="1" style="color:var(--accent);text-transform:none;letter-spacing:0;font-weight:600">+ Add</a></span></h2><div class="card"><div class="week">` + days.map((d) => {
    const dots = [...new Set(list.filter((x) => x.day === d).map((x) => x.color))].slice(0, 3);
    return `<div class="wday ${d === today ? "on" : ""}" data-day="${d}" style="cursor:pointer"><div class="sub">${new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short" })}</div>
      <div class="wnum">${Number(d.slice(8))}</div><div class="wdots">${dots.map((c) => `<i style="background:${esc(c)}"></i>`).join("")}</div></div>`;
  }).join("") + `</div>`;
  h += list.length
    ? list.slice(0, 6).map((x) => `<div class="wev" ${x.ev ? `data-ev="${x.ev.id}" style="cursor:pointer"` : x.billId ? `data-billid="${x.billId}" style="cursor:pointer"` : ""}><i style="background:${esc(x.color)}"></i><span class="sub" style="width:74px;margin:0">${esc(x.when)}</span><span>${esc(x.text)}</span></div>`).join("")
    : `<div class="sub" style="margin-top:10px">Nothing on the calendar this week.</div>`;
  return h + `</div>`;
}
// ---------- calendar events and away times (P13) ----------
let weekEvents = [];
const canEditEvent = (e) => !e.id || (e.source !== "phone" && (e.member_id === me.id || member?.role === "admin"));
const timeOf = (ts) => { const d = new Date(ts); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

function openEvent(e) {
  const isNew = !e.id;
  const mineOnly = member?.role !== "admin";
  const who = e.member_id ?? me.id;
  const start = e.starts_at ? localISO(new Date(e.starts_at)) : localISO();
  const end = e.ends_at ? localISO(new Date(e.ends_at)) : "";
  const allDay = isNew ? true : !!e.all_day;
  const fam = familyList().filter((p) => !mineOnly || p.id === me.id);
  let h = `<h2>${isNew ? "Add to the calendar" : "Edit calendar entry"}</h2><div class="card">
    <label style="margin-top:0">Who</label>
    <select id="evWho" ${fam.length < 2 ? "disabled" : ""}>${fam.map((p) => `<option value="${p.id}" ${p.id === who ? "selected" : ""}>${esc(p.display_name)}</option>`).join("")}</select>
    <label>What kind</label>
    <select id="evKind"><option value="event">Event or appointment</option><option value="away" ${e.kind === "away" ? "selected" : ""}>Away (trip, work, out of town)</option></select>
    <label for="evTitle">What</label>
    <input id="evTitle" maxlength="60" placeholder="Dentist, hunting trip, work trip…" value="${esc(e.title ?? "")}">
    <div class="check"><input type="checkbox" id="evAllDay" ${allDay ? "checked" : ""}><label for="evAllDay" style="margin:0;color:var(--text)">All day</label></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
      <div><label for="evStart">Starts</label><input id="evStart" type="date" value="${start}"></div>
      <div class="evTime"><label for="evStartT">Time</label><input id="evStartT" type="time" value="${e.starts_at && !e.all_day ? timeOf(e.starts_at) : "09:00"}"></div>
      <div><label for="evEnd">Ends (optional)</label><input id="evEnd" type="date" value="${end}"></div>
      <div class="evTime"><label for="evEndT">Time</label><input id="evEndT" type="time" value="${e.ends_at && !e.all_day ? timeOf(e.ends_at) : ""}"></div>
    </div>
    <label for="evNotes">Notes (optional)</label>
    <input id="evNotes" maxlength="200" value="${esc(e.notes ?? "")}">
    <button class="btn" id="evSave">Save</button>
    <button class="btn ghost" id="evBack">Cancel</button>
    ${isNew ? "" : `<button class="btn ghost" id="evDel" style="color:var(--red)">Delete</button>`}
    <div class="err" id="evErr"></div></div>`;
  $("tab-board").innerHTML = h;
  window.scrollTo(0, 0);
  const showTimes = () => document.querySelectorAll(".evTime").forEach((el) => el.classList.toggle("hidden", $("evAllDay").checked));
  $("evAllDay").addEventListener("change", showTimes); showTimes();
  $("evBack").addEventListener("click", loadBoard);
  $("evDel")?.addEventListener("click", async () => {
    if (!confirm(`Delete "${e.title}"?`)) return;
    const { error } = await db.from("events").delete().eq("id", e.id);
    if (error) return ($("evErr").textContent = "Couldn't delete: " + error.message);
    loadBoard();
  });
  $("evSave").addEventListener("click", async () => {
    $("evErr").textContent = "";
    const title = $("evTitle").value.trim();
    const sd = $("evStart").value, ed = $("evEnd").value, all = $("evAllDay").checked;
    if (!title) return ($("evErr").textContent = "Say what it is, like Dentist or Work trip.");
    if (!sd) return ($("evErr").textContent = "Pick the start date.");
    if (ed && ed < sd) return ($("evErr").textContent = "The end date is before the start date.");
    const startsAt = new Date(`${sd}T${all ? "00:00" : $("evStartT").value || "09:00"}`);
    let endsAt = null;
    if (ed || (!all && $("evEndT").value)) endsAt = new Date(`${ed || sd}T${all ? "23:59" : $("evEndT").value || "23:59"}`);
    if (endsAt && endsAt < startsAt) return ($("evErr").textContent = "It ends before it starts.");
    const fields = { member_id: $("evWho").value, kind: $("evKind").value, title, all_day: all,
      starts_at: startsAt.toISOString(), ends_at: endsAt ? endsAt.toISOString() : null, notes: $("evNotes").value.trim() || null };
    const { error } = isNew ? await db.from("events").insert(fields) : await db.from("events").update(fields).eq("id", e.id);
    if (error) return ($("evErr").textContent = "Couldn't save: " + error.message);
    loadBoard();
  });
}

// ---------- month calendar (P22) ----------
function addDaysISO(iso, n) { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return localISO(d); }
async function openMonth(monthIso, pickDay) {
  const first = new Date(monthIso + "T12:00:00");
  const gridStart = addDaysISO(monthIso, -first.getDay());
  const gridEnd = addDaysISO(gridStart, 41);
  const prev = localISO(new Date(first.getFullYear(), first.getMonth() - 1, 1, 12));
  const next = localISO(new Date(first.getFullYear(), first.getMonth() + 1, 1, 12));
  const today = localISO();
  const sel = pickDay || (today.slice(0, 7) === monthIso.slice(0, 7) ? today : monthIso);
  $("tab-board").innerHTML = `<div class="sub center" style="padding:30px">Loading the calendar…</div>`;
  const [ev, bl] = await Promise.all([
    db.from("events").select("id,title,kind,starts_at,ends_at,all_day,member_id,notes,source").lte("starts_at", gridEnd + "T23:59:59")
      .or(`starts_at.gte.${gridStart},ends_at.gte.${gridStart}`).order("starts_at").limit(500),
    db.from("bills").select("id,name,amount,due_date,paid,owner_id,logo_url").gte("due_date", gridStart).lte("due_date", gridEnd).order("due_date"),
  ]);
  const byDay = {};
  const put = (d, kind, x) => ((byDay[d] ??= { ev: [], bl: [] })[kind].push(x));
  for (const e of ev.data || []) {
    let d = localISO(new Date(e.starts_at));
    const end = e.ends_at ? localISO(new Date(e.ends_at)) : d;
    for (let n = 0; d <= end && n < 62; n++, d = addDaysISO(d, 1)) put(d, "ev", e);
  }
  for (const b of bl.data || []) put(b.due_date, "bl", b);
  weekEvents = ev.data || [];

  const title = first.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  let h = `<div class="row" style="justify-content:space-between;margin-top:10px">
      <button class="btn ghost" data-mnav="${prev}" style="width:auto;min-height:40px;margin:0;padding:0 14px">‹</button>
      <h2 style="margin:0">${esc(title)}</h2>
      <button class="btn ghost" data-mnav="${next}" style="width:auto;min-height:40px;margin:0;padding:0 14px">›</button></div>
    <div class="mcal">${["S", "M", "T", "W", "T", "F", "S"].map((x) => `<div class="mhead">${x}</div>`).join("")}`;
  for (let i = 0; i < 42; i++) {
    const d = addDaysISO(gridStart, i);
    const it = byDay[d] || { ev: [], bl: [] };
    const dots = [...new Set(it.ev.map((e) => people[e.member_id]?.color ?? "#8A919E"))].slice(0, 3)
      .map((c) => `<i style="background:${esc(c)}"></i>`).join("") + (it.bl.some((b) => !b.paid) ? `<i style="background:#F2C14E"></i>` : "");
    h += `<div class="mday${d.slice(0, 7) !== monthIso.slice(0, 7) ? " out" : ""}${d === today ? " today" : ""}${d === sel ? " sel" : ""}" data-day="${d}">
      <div>${Number(d.slice(8))}</div><div class="wdots">${dots}</div></div>`;
  }
  h += `</div>`;

  // the picked day
  const it = byDay[sel] || { ev: [], bl: [] };
  h += `<h2 class="row" style="justify-content:space-between">${esc(fmtDate(sel))} <a href="#" data-addon="${sel}" class="hlink">+ Add</a></h2><div class="card">`;
  h += it.ev.length ? it.ev.map((e) => {
    const p = people[e.member_id];
    const time = e.all_day ? "All day" : new Date(e.starts_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    return `<div class="wev" ${canEditEvent(e) || e.source === "phone" ? `data-ev="${e.id}" style="cursor:pointer"` : ""}><i style="background:${esc(p?.color ?? "#8A919E")}"></i>
      <span class="sub" style="width:74px;margin:0">${esc(time)}</span><span>${esc(p?.display_name ?? "Someone")}${e.kind === "away" ? " away" : ""} · ${esc(e.title)}${e.notes ? `<span class="sub"> · ${esc(e.notes)}</span>` : ""}</span></div>`;
  }).join("") : `<div class="sub">Nothing on the calendar.</div>`;
  if (it.bl.length) h += it.bl.map((b) => `<div class="wev" data-billid="${b.id}" style="cursor:pointer"><i style="background:${b.paid ? "#7D8594" : "#F2C14E"}"></i>
      <span class="sub" style="width:74px;margin:0">${b.paid ? "Paid" : "Due"}</span><span>${esc(b.name)} · ${money(b.amount)}${b.owner_id ? ` <span class="sub">(${esc(people[b.owner_id]?.display_name ?? "personal")})</span>` : ""}</span></div>`).join("");
  h += `</div><button class="btn ghost" id="calBack">Back to Home</button>`;
  $("tab-board").innerHTML = h;
  $("calBack").addEventListener("click", loadBoard);
}

async function openAllEvents() {
  const today = localISO();
  const { data } = await db.from("events").select("id,title,kind,starts_at,ends_at,all_day,member_id,notes,source")
    .or(`starts_at.gte.${today},ends_at.gte.${today}`).order("starts_at").limit(100);
  const rows = data || [];
  weekEvents = rows;
  let h = `<h2 class="row" style="justify-content:space-between">Coming up <a href="#" data-addev="1" style="color:var(--accent);text-transform:none;letter-spacing:0;font-weight:600">+ Add</a></h2>`;
  h += rows.length ? rows.map((e) => {
    const p = people[e.member_id];
    const sd = localISO(new Date(e.starts_at)), ed = e.ends_at ? localISO(new Date(e.ends_at)) : sd;
    let when = fmtDate(sd) + (ed !== sd ? " – " + fmtDate(ed) : "");
    if (!e.all_day) when += " · " + new Date(e.starts_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    return `<div class="card row" ${canEditEvent(e) || e.source === "phone" ? `data-ev="${e.id}" style="cursor:pointer"` : ""}>
      <i style="width:10px;height:10px;border-radius:5px;flex:none;background:${esc(p?.color ?? "#8A919E")}"></i>
      <div class="grow"><div class="name">${esc(p?.display_name ?? "Someone")}${e.kind === "away" ? " away" : ""} · ${esc(e.title)}</div>
      <div class="sub">${esc(when)}${e.notes ? " · " + esc(e.notes) : ""}</div></div></div>`;
  }).join("") : `<div class="card sub">Nothing on the calendar yet.</div>`;
  h += `<button class="btn ghost" id="evAllBack">Back</button>`;
  $("tab-board").innerHTML = h;
  window.scrollTo(0, 0);
  $("evAllBack").addEventListener("click", loadBoard);
}

// ---------- family photos (P14) ----------
let photoRows = [];
async function signPhotos(rows) {
  if (!rows.length) return {};
  const paths = rows.flatMap((r) => [r.path, r.thumb_path].filter(Boolean));
  const { data } = await db.storage.from("family-photos").createSignedUrls(paths, 3600);
  return Object.fromEntries((data || []).filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
}
// P47: Home just shows the album button with a count
async function fillHomePhotos() {
  const { count, data } = await db.from("photos").select("created_at", { count: "exact" }).eq("purpose", "family").order("created_at", { ascending: false }).limit(1);
  const el = $("homePhotos");
  if (!el) return;
  el.textContent = count ? `${count} photos & videos · newest ${agoText(data?.[0]?.created_at)}` : "No photos yet - tap + Add";
}
async function openAllPhotos() {
  $("tab-board").innerHTML = `<h2 class="row" style="justify-content:space-between">Family photos <a href="#" data-addph="family" class="hlink">+ Add</a></h2><div id="allPhotos" class="phgrid"><div class="sub">Loading…</div></div>
    <h2 class="row" style="justify-content:space-between">TV backgrounds <a href="#" data-addph="background" class="hlink">+ Add</a></h2>
    <div class="sub" style="margin-top:-4px">Pictures to use behind the TV board. They don't rotate with the family photos. On the TV: ✱ > Background.</div>
    <div id="bgPhotos" class="phgrid" style="margin-top:8px"></div><button class="btn ghost" data-back="1">Back</button>`;
  window.scrollTo(0, 0);
  $("tab-board").querySelector("[data-back]").addEventListener("click", loadBoard);
  const { data } = await db.from("photos").select("id,path,caption,taken_on,show_on_board,uploaded_by,created_at,purpose,kind,thumb_path,duration_s").order("created_at", { ascending: false }).limit(300);
  const rows = data || [];
  const urls = await signPhotos(rows);
  photoRows = rows.map((r) => ({ ...r, url: urls[r.path], thumb: r.thumb_path ? urls[r.thumb_path] : null }));
  // P50: videos show their preview picture with a play mark
  const tile = (r) => `<button class="ph" data-ph="${r.id}" style="background-image:url('${esc((r.kind === "video" ? r.thumb : r.url) ?? "")}')">${r.kind === "video" ? `<span class="phplay">▶${r.duration_s ? " " + r.duration_s + "s" : ""}</span>` : ""}${r.show_on_board ? "" : `<span class="phtag">Not on TV</span>`}</button>`;
  db.rpc("storage_used_mb").then(({ data: mb }) => {
    if (mb == null || !$("allPhotos")) return;
    const note = document.createElement("div");
    note.className = "sub";
    note.style.margin = "10px 0 0";
    note.textContent = `Storage used: ${mb} MB of 1,000 MB (photos, videos and bill pages). Videos: up to 60 seconds each.`;
    $("allPhotos").insertAdjacentElement("afterend", note);
  });
  const fam = photoRows.filter((r) => r.purpose !== "background"), bgs = photoRows.filter((r) => r.purpose === "background");
  $("allPhotos").innerHTML = fam.length ? fam.map(tile).join("") : `<div class="card sub center" style="grid-column:1/-1">No photos yet.</div>`;
  $("bgPhotos").innerHTML = bgs.length ? bgs.map(tile).join("") : `<div class="card sub center" style="grid-column:1/-1">No backgrounds yet. Any family photo can be a background too.</div>`;
}
function openPhoto(r) {
  const mineOrAdmin = r.uploaded_by === me.id || member?.role === "admin";
  const by = people[r.uploaded_by]?.display_name ?? "Someone";
  let h = `<div class="card" style="padding:10px">${r.kind === "video"
      ? `<video src="${esc(r.url ?? "")}" ${r.thumb ? `poster="${esc(r.thumb)}"` : ""} controls playsinline style="width:100%;border-radius:12px;display:block;background:#000"></video>`
      : `<img src="${esc(r.url ?? "")}" alt="" style="width:100%;border-radius:12px;display:block">`}
    <div class="sub" style="margin:10px 4px 0">${r.caption ? esc(r.caption) + " · " : ""}Added by ${esc(by)} · ${fmtDate(localISO(new Date(r.created_at)))}</div></div>`;
  if (mineOrAdmin) {
    h += `<label for="phCap">Caption</label><input id="phCap" maxlength="80" value="${esc(r.caption ?? "")}" placeholder="Lake trip, Brock's first deer…">
      <div class="check"><input type="checkbox" id="phTv" ${r.show_on_board ? "checked" : ""}><label for="phTv" style="margin:0;color:var(--text)">Show on the TV</label></div>
      <label for="phUse">Use it as</label>
      <select id="phUse"><option value="family" ${r.purpose !== "background" ? "selected" : ""}>Family photo (rotates on the TV)</option><option value="background" ${r.purpose === "background" ? "selected" : ""}>TV background only</option></select>
      <button class="btn" id="phSave">Save</button>
      <button class="btn ghost" id="phDel" style="color:var(--red)">Delete photo</button>`;
  }
  h += `<button class="btn ghost" data-allph="1">Back to photos</button><div class="err" id="phErr"></div>`;
  $("tab-board").innerHTML = h;
  window.scrollTo(0, 0);
  $("phSave")?.addEventListener("click", async () => {
    const { error } = await db.from("photos").update({ caption: $("phCap").value.trim() || null, show_on_board: $("phTv").checked, purpose: $("phUse").value }).eq("id", r.id);
    if (error) return ($("phErr").textContent = "Couldn't save: " + error.message);
    openAllPhotos();
  });
  $("phDel")?.addEventListener("click", async () => {
    if (!confirm(`Delete this ${r.kind === "video" ? "video" : "photo"} for everyone? This can't be undone.`)) return;
    const { error } = await db.from("photos").delete().eq("id", r.id);
    if (error) return ($("phErr").textContent = "Couldn't delete: " + error.message);
    await db.storage.from("family-photos").remove([r.path, r.thumb_path].filter(Boolean));
    openAllPhotos();
  });
}
// shrink big phone photos before uploading (long side 1920px, JPEG)
function scaledJpeg(file, max = 1920) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't read that image"))), "image/jpeg", 0.85);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => reject(new Error("Couldn't read that image"));
    img.src = URL.createObjectURL(file);
  });
}
let pickPurpose = "family";
const photoPicker = Object.assign(document.createElement("input"), { type: "file", accept: "image/*,video/*", multiple: true });
// P50: a video's length and a preview picture from its first moments
function videoInfo(file) {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.preload = "metadata"; v.muted = true; v.playsInline = true;
    const url = URL.createObjectURL(file);
    const fail = () => { URL.revokeObjectURL(url); reject(new Error("Couldn't read that video")); };
    v.onerror = fail;
    v.onloadedmetadata = () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); };
    v.onseeked = () => {
      const k = Math.min(1, 640 / Math.max(v.videoWidth || 640, v.videoHeight || 640));
      const c = document.createElement("canvas");
      c.width = Math.round((v.videoWidth || 640) * k); c.height = Math.round((v.videoHeight || 360) * k);
      c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
      c.toBlob((b) => { URL.revokeObjectURL(url); resolve({ duration: v.duration, thumb: b }); }, "image/jpeg", 0.8);
    };
    setTimeout(fail, 20000);
    v.src = url;
  });
}
photoPicker.style.display = "none";
document.body.appendChild(photoPicker);
photoPicker.addEventListener("change", async () => {
  const files = [...(photoPicker.files || [])];
  photoPicker.value = "";
  if (!files.length) return;
  const status = (t) => { const el = $("allPhotos") || $("homePhotos"); if (el) el.innerHTML = el.id === "homePhotos" ? esc(t) : `<div class="sub" style="grid-column:1/-1">${esc(t)}</div>`; };
  let done = 0, failed = 0;
  const why = [];
  for (const f of files) {
    status(`Uploading ${done + failed + 1} of ${files.length}…`);
    if (String(f.type).startsWith("video/")) {
      try {
        if (f.size > 50 * 1048576) throw new Error(`${f.name}: too big (${Math.round(f.size / 1048576)} MB - the limit is 50 MB)`);
        const info = await videoInfo(f);
        if (info.duration > 61) throw new Error(`${f.name}: ${Math.round(info.duration)} seconds - videos can be up to 60 seconds`);
        const ext = /quicktime|mov/i.test(f.type + f.name) ? "mov" : "mp4";
        const stem = `${me.id}/photos/${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const up = await db.storage.from("family-photos").upload(`${stem}.${ext}`, f, { contentType: ext === "mov" ? "video/quicktime" : "video/mp4" });
        if (up.error) throw up.error;
        let thumbPath = null;
        if (info.thumb) {
          const t = await db.storage.from("family-photos").upload(`${stem}-thumb.jpg`, info.thumb, { contentType: "image/jpeg" });
          if (!t.error) thumbPath = `${stem}-thumb.jpg`;
        }
        const { error } = await db.from("photos").insert({ path: `${stem}.${ext}`, uploaded_by: me.id, purpose: "family", kind: "video", thumb_path: thumbPath,
          duration_s: Math.round(info.duration), bytes: f.size, taken_on: f.lastModified ? localISO(new Date(f.lastModified)) : null });
        if (error) { await db.storage.from("family-photos").remove([`${stem}.${ext}`, thumbPath].filter(Boolean)); throw error; }
        done++;
      } catch (e) { failed++; why.push(e?.message || String(e)); }
      continue;
    }
    try {
      const blob = await scaledJpeg(f);
      const path = `${me.id}/photos/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
      const up = await db.storage.from("family-photos").upload(path, blob, { contentType: "image/jpeg" });
      if (up.error) throw up.error;
      const { error } = await db.from("photos").insert({ path, uploaded_by: me.id, purpose: pickPurpose, bytes: blob.size, taken_on: f.lastModified ? localISO(new Date(f.lastModified)) : null });
      if (error) { await db.storage.from("family-photos").remove([path]); throw error; }
      done++;
    } catch { failed++; }
  }
  if (failed) alert(`${done} uploaded, ${failed} didn't work.` + (why.length ? "\n\n" + why.join("\n") : "") + `\n\n(Some iPhone photos need "Most Compatible" camera format.)`);
  if ($("allPhotos")) openAllPhotos(); else loadBoard();
});

// ---------- bill pages: photos or PDF pages (P15) ----------
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/";
let pdfjsLib = null;
async function loadPdfJs() {
  if (pdfjsLib) return pdfjsLib;
  pdfjsLib = await import(PDFJS + "pdf.min.mjs");
  const boot = new Blob([`import "${PDFJS}pdf.worker.min.mjs";`], { type: "text/javascript" });
  pdfjsLib.GlobalWorkerOptions.workerPort = new Worker(URL.createObjectURL(boot), { type: "module" });
  return pdfjsLib;
}
async function pdfToJpegs(file, maxPages = 15) {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
  const out = [];
  for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 1600 / base.width });
    const c = document.createElement("canvas"); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    out.push(await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("page"))), "image/jpeg", 0.85)));
  }
  return { pages: out, total: doc.numPages };
}
const billFolder = (bill) => (bill.owner_id ? `${me.id}/bills/${bill.id}` : `household/${bill.id}`);
async function signBillPages(paths) {
  if (!paths?.length) return [];
  const { data } = await db.storage.from("bill-media").createSignedUrls(paths, 3600);
  const m = Object.fromEntries((data || []).filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
  return paths.map((pth) => m[pth]).filter(Boolean);
}
async function drawPages() {
  const bill = editing || {};
  const pages = bill.full_images || [];
  $("addPages").classList.toggle("hidden", !bill.id);
  $("pagesHint").textContent = bill.id ? (pages.length ? "Tap a page to see it full size. Pages save right away." : "Add a photo or screenshot of the bill, or a PDF.")
    : "Save the bill first, then open it again to add its pages.";
  if (!pages.length) { $("bPages").innerHTML = ""; return; }
  const urls = await signBillPages(pages);
  $("bPages").innerHTML = urls.map((u, k) => `<div class="ph" style="background-image:url('${esc(u)}')" data-page="${k}"><span class="pgn">${k + 1}</span><button type="button" class="pgx" data-delpage="${k}" aria-label="Remove page">×</button></div>`).join("");
}
async function savePages(bill, pages) {
  const { error } = await db.from("bills").update({ full_images: pages }).eq("id", bill.id);
  if (error) throw error;
  bill.full_images = pages;
}
const pagePicker = Object.assign(document.createElement("input"), { type: "file", accept: "image/*,application/pdf", multiple: true });
pagePicker.style.display = "none";
document.body.appendChild(pagePicker);
$("addPages").addEventListener("click", () => pagePicker.click());
pagePicker.addEventListener("change", async () => {
  const files = [...(pagePicker.files || [])];
  pagePicker.value = "";
  const bill = editing;
  if (!files.length || !bill?.id) return;
  const pages = [...(bill.full_images || [])];
  const say = (t) => ($("pagesHint").textContent = t);
  try {
    for (const f of files) {
      let blobs = [];
      if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) {
        say("Reading the PDF…");
        const r = await pdfToJpegs(f);
        blobs = r.pages;
        if (r.total > r.pages.length) alert(`That PDF has ${r.total} pages; the first ${r.pages.length} were added.`);
      } else {
        blobs = [await scaledJpeg(f, 2000)];
      }
      for (const b of blobs) {
        say(`Uploading page ${pages.length + 1}…`);
        const path = `${billFolder(bill)}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
        const up = await db.storage.from("bill-media").upload(path, b, { contentType: "image/jpeg" });
        if (up.error) throw up.error;
        pages.push(path);
        await savePages(bill, pages);
      }
    }
    say("");
  } catch (err) {
    say("Couldn't add that: " + (err?.message || err));
  }
  drawPages();
});
$("bPages").addEventListener("click", async (e) => {
  const bill = editing;
  const del = e.target.closest("[data-delpage]");
  if (del) {
    e.stopPropagation();
    if (!confirm("Remove this page from the bill?")) return;
    const k = Number(del.dataset.delpage);
    const pages = [...(bill.full_images || [])];
    const [gone] = pages.splice(k, 1);
    try { await savePages(bill, pages); await db.storage.from("bill-media").remove([gone]); } catch (err) { $("pagesHint").textContent = "Couldn't remove: " + err.message; }
    return drawPages();
  }
  const pg = e.target.closest("[data-page]");
  if (pg) openViewer(bill.full_images, bill.name || "Bill", Number(pg.dataset.page));
});

// full-screen page viewer (phone)
async function openViewer(paths, title, startAt = 0) {
  const v = $("viewer");
  v.innerHTML = `<div class="vbar"><span>${esc(title)}</span><button class="btn ghost" id="vClose" style="width:auto;min-height:38px;margin:0;padding:0 16px">Close</button></div><div class="sub center" style="color:#ccc">Loading…</div>`;
  v.classList.remove("hidden");
  document.body.style.overflow = "hidden";
  $("vClose").addEventListener("click", closeViewer);
  const urls = await signBillPages(paths);
  v.innerHTML = `<div class="vbar"><span>${esc(title)} · ${urls.length} page${urls.length === 1 ? "" : "s"}</span><button class="btn ghost" id="vClose" style="width:auto;min-height:38px;margin:0;padding:0 16px">Close</button></div>` +
    urls.map((u, k) => `<img src="${esc(u)}" alt="Page ${k + 1}" id="vpage${k}">`).join("");
  $("vClose").addEventListener("click", closeViewer);
  if (startAt) setTimeout(() => $("vpage" + startAt)?.scrollIntoView(), 50);
}
function closeViewer() { $("viewer").classList.add("hidden"); $("viewer").innerHTML = ""; document.body.style.overflow = ""; }
let viewerBills = {};
function viewBillButton(info, name) {
  const pages = info?.full_images || [];
  if (!pages.length) return "";
  const key = "v" + Math.random().toString(36).slice(2, 8);
  viewerBills[key] = { pages, name };
  return `<button class="btn ghost" data-viewbill="${key}">View the bill (${pages.length} page${pages.length === 1 ? "" : "s"})</button>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-viewbill]");
  if (!b) return;
  const vb = viewerBills[b.dataset.viewbill];
  if (vb) openViewer(vb.pages, vb.name);
});

function fmtShort(iso) { return new Date(iso + "T12:00:00").toLocaleDateString("en-US", { weekday: "short" }); }

function itemRow(i) {
  const d = daysUntil(i.due);
  const cls = i.paid ? "paid" : d < 0 ? "late" : d <= 7 ? "soon" : "";
  let status = i.paid ? "Paid ✓" : dueLabel(i.due);
  if (i.paid && i.shareId) status = i.confirmed ? "Paid ✓ · confirmed" : `Paid · ${methodLabel(i.method, i.info)} · waiting for ${payeeFor(i.info)?.display_name ?? "admin"} to confirm`;
  const key = i.shareId ? "s:" + i.shareId : "p:" + i.personalId;
  return `<div class="card row" data-card="${key}" style="cursor:pointer"><div class="grow"><div class="name">${esc(i.name)}</div>
    <div class="sub ${cls}">${esc(status)}</div></div>
    <div class="amt ${i.paid ? "paid" : ""}">${money(i.amount)}</div></div>`;
}

// ---------- pay online + account number (P23) ----------
function normUrl(v) {
  v = String(v || "").trim();
  if (!v) return null;
  return /^https?:\/\//i.test(v) ? v : "https://" + v;
}
function payBox(info) {
  if (!info) return "";
  let h = "";
  if (info.autopay) {
    const adm = payeeFor(info);
    const note = info.pay_note || `Paid automatically from ${adm?.display_name ?? "the bill administrator"}'s account. Don't pay the company — send ${adm?.display_name ?? "them"} your share.`;
    h += `<div class="card" style="margin-top:12px;border:1px solid #2E6B3C"><div class="sub" style="margin:0;color:#7FD18B;font-weight:700">AUTOPAY</div>
      <div style="font-size:17px;font-weight:600;margin-top:4px">${esc(note)}</div></div>`;
    const site = info.pay_url || (info.website && info.website.includes(".") ? "https://" + info.website.replace(/^https?:\/\//i, "") : "");
    if (site) h += `<a class="hlink" href="${esc(site)}" target="_blank" rel="noopener" style="display:block;margin-top:8px">🌐 Open website (to check the account)</a>`;   // P63
    return h;
  }
  const url = info.pay_url || (info.website && info.website.includes(".") ? "https://" + info.website : "");
  if (info.pay_note) h += `<div class="card" style="margin-top:12px"><div style="font-weight:600">${esc(info.pay_note)}</div></div>`;
  if (url) h += `<a class="btn ghost" href="${esc(url)}" target="_blank" rel="noopener" style="display:flex;align-items:center;justify-content:center;text-decoration:none">🌐 Pay online${info.pay_url ? "" : ` (${esc(info.website)})`}</a>`;
  if (info.account_number) h += `<div class="row" style="margin-top:12px"><div class="grow"><div class="sub" style="margin:0">Account number</div>
      <div style="font-weight:700;letter-spacing:1px">${esc(info.account_number)}</div></div>
      <button type="button" class="chip" data-copy="${esc(info.account_number)}" style="border:0;min-height:36px;padding:0 14px">Copy</button></div>`;
  if (url) h += `<div class="sub" style="margin-top:8px">After paying on the website, come back and mark it paid.</div>`;
  if (!url && !info.account_number && info.id) {
    const canEdit = info.owner_id ? info.owner_id === me.id : canManage();
    h += `<div class="sub" style="margin-top:12px">No payment link saved for this bill yet.</div>`;
    if (canEdit) h += `<button type="button" class="btn ghost" data-addlink="${info.id}">+ Add a payment link</button>`;
  }
  return h;
}

// ---------- open any bill from anywhere (P25) ----------
const BILL_FIELDS = "id,name,amount,due_date,paid,owner_id,admin_id,show_on_board,logo_url,website,repeat_kind,repeat_days,full_images,pay_url,account_number,autopay,pay_note,priority";
async function openBillById(id) {
  const { data: b } = await db.from("bills").select(BILL_FIELDS).eq("id", id).maybeSingle();
  if (!b) return;
  const { data: sh } = await db.from("bill_share_amounts").select("id,share_amount,paid,paid_method,confirmed").eq("bill_id", id).eq("member_id", me.id).maybeSingle();
  if (!document.querySelector('nav button[data-tab="board"]').classList.contains("on")) document.querySelector('nav button[data-tab="board"]').click();
  if (sh) return openShare({ shareId: sh.id, billId: id, name: b.name, amount: Number(sh.share_amount), billAmount: Number(b.amount),
    paid: sh.paid, method: sh.paid_method, confirmed: sh.confirmed, due: b.due_date, kind: "household", info: b });
  if (b.owner_id === me.id) return openShare({ personalId: b.id, bill: b, name: b.name, amount: Number(b.amount), paid: b.paid, due: b.due_date,
    kind: b.show_on_board ? "personal" : "private", info: b });
  openHelp(b);
}
// jump to the Bills tab and open that bill's editor
async function editBillById(id) {
  document.querySelector('nav button[data-tab="bills"]').click();
  for (let n = 0; n < 40; n++) {
    const el = document.querySelector(`[data-edit="${id}"], [data-mine="${id}"]`);
    if (el) { el.click(); setTimeout(() => $("bPayUrl")?.scrollIntoView({ block: "center" }), 150); $("bPayUrl")?.focus(); return; }
    await new Promise((r) => setTimeout(r, 100));
  }
}
document.addEventListener("click", async (e) => {
  const c = e.target.closest("[data-copy]");
  if (!c) return;
  try { await navigator.clipboard.writeText(c.dataset.copy); c.textContent = "Copied ✓"; }
  catch { c.textContent = "Couldn't copy"; }
  setTimeout(() => (c.textContent = "Copy"), 2000);
});

// ---------- "could use a hand" (P21): help pay someone else's bill ----------
function openHelp(b) {
  const owner = people[b.owner_id];
  const admin = people[b.admin_id] || owner || payee();
  const d = daysUntil(b.due_date);
  let h = `<h2>${owner ? esc(owner.display_name) + "'s " : ""}${esc(b.name)}</h2><div class="card">
    <div class="sub">${d < 0 ? `${-d} day${d === -1 ? "" : "s"} overdue` : dueLabel(b.due_date)}</div><div class="big">${money(b.amount)}</div>`;
  if (admin && admin.id !== me.id) {
    h += `<label for="helpAmt">How much do you want to send ${esc(admin.display_name)}?</label>
      <input id="helpAmt" inputmode="decimal" value="${Number(b.amount).toFixed(2)}">`;
    if (admin.cashtag) {
      h += `<a class="btn" id="helpCash" target="_blank" rel="noopener" style="display:flex;align-items:center;justify-content:center;text-decoration:none;background:#00D64F;color:#04210F">Send with Cash App</a>
        <div class="sub center" style="margin-top:6px">Opens Cash App to ${esc(admin.display_name)} (${esc(admin.cashtag)}) with the amount filled in. You press Pay in Cash App.</div>`;
    } else {
      h += `<div class="sub" style="margin-top:10px">${esc(admin.display_name)} hasn't added a Cash App tag yet (Me tab).</div>`;
    }
    if (admin.phone) h += `<a class="btn ghost" id="helpText" style="display:flex;align-items:center;justify-content:center;text-decoration:none">💬 Text ${esc(admin.display_name)}</a>`;
    // P30: record it so ${admin} sees "received from me" on their Bills tab
    h += `<button class="btn ghost" data-sent="cashapp">I sent it with Cash App</button>
      <button class="btn ghost" data-sent="other">I paid ${esc(admin.display_name)} another way</button>
      <div class="err" id="helpErr"></div><div id="helpMine"></div>`;
  }
  h += payBox(b);
  h += viewBillButton(b, b.name);
  h += `<button class="btn ghost" data-back="1">Back</button></div>`;
  $("tab-board").innerHTML = h;
  window.scrollTo(0, 0);
  const refresh = () => {
    const amt = parseFloat(String($("helpAmt")?.value || "").replace(/[$,]/g, "")) || 0;
    if ($("helpCash")) { $("helpCash").href = cashAppLink(amt, admin) || "#"; $("helpCash").textContent = `Send ${money(amt)} with Cash App`; }
    if ($("helpText")) $("helpText").href = smsLink(admin.phone, `Hey ${admin.display_name}, I saw ${b.name} on the Family Billboard (${money(b.amount)}). I can help with ${money(amt)} — sending it now.`);
  };
  $("helpAmt")?.addEventListener("input", refresh);
  refresh();
  $("tab-board").querySelector("[data-back]").addEventListener("click", loadBoard);
  if (!(admin && admin.id !== me.id)) return;
  // P30: what I've already sent toward this bill
  const paintMine = async () => {
    const { data } = await db.from("bill_payments").select("id,amount,method,sent_on,confirmed").eq("bill_id", b.id).eq("from_member", me.id).order("created_at");
    $("helpMine").innerHTML = (data || []).length ? `<div class="sub" style="margin-top:12px">What you've sent toward this bill:</div>` + data.map((p) =>
      `<div class="row" style="margin-top:4px"><div class="grow">${money(p.amount)} · ${p.method === "cashapp" ? "Cash App" : "other way"} · ${esc(fmtDate(p.sent_on))}
        <span class="${p.confirmed ? "" : "soon"}" style="${p.confirmed ? "color:var(--paid)" : ""}">${p.confirmed ? " · received ✓" : ` · waiting for ${esc(admin.display_name)} to confirm`}</span></div>
        ${p.confirmed ? "" : `<button type="button" class="chip" data-unsent="${p.id}" style="border:0;min-height:30px;color:var(--red)">Undo</button>`}</div>`).join("") : "";
    $("helpMine").querySelectorAll("[data-unsent]").forEach((x) => x.addEventListener("click", async () => {
      if (!confirm("Take this back? Only if you didn't actually send it.")) return;
      const { error } = await db.from("bill_payments").delete().eq("id", x.dataset.unsent);
      if (error) return ($("helpErr").textContent = "Couldn't undo: " + error.message);
      paintMine();
    }));
  };
  $("tab-board").querySelectorAll("[data-sent]").forEach((btn) => btn.addEventListener("click", async () => {
    const amt = parseFloat(String($("helpAmt")?.value || "").replace(/[$,]/g, "")) || 0;
    if (amt <= 0) return ($("helpErr").textContent = "Type how much you sent first.");
    btn.disabled = true;
    const { error } = await db.from("bill_payments").insert({ bill_id: b.id, amount: Math.round(amt * 100) / 100, method: btn.dataset.sent });
    btn.disabled = false;
    if (error) return ($("helpErr").textContent = "Couldn't save: " + error.message);
    $("helpErr").style.color = "var(--paid)";
    $("helpErr").textContent = `Saved ✓ — ${admin.display_name} will see ${money(amt)} from you on their Bills tab.`;
    paintMine();
  }));
  paintMine();
}

// ---------- marking shares paid (P8) ----------
let boardItems = [];
// household shares are paid back to the admin
const payee = () => Object.values(people).find((p) => p.role === "admin");
const payeeFor = (info) => (info && people[info.admin_id]) || payee();
let helpBills = [];
function methodLabel(m, info) {
  const who = payeeFor(info)?.display_name ?? "admin";
  return { to_admin: `paid ${who}`, direct: "paid the company", cashapp: "Cash App", other: "other" }[m] ?? "paid";
}
function cashAppLink(amount, person = payee()) {
  const tag = String(person?.cashtag ?? "").trim().replace(/^\$/, "");
  if (!tag) return null;
  return `https://cash.app/$${encodeURIComponent(tag)}/${Number(amount).toFixed(2)}`;
}

function openShare(i) {
  const pay = payeeFor(i.info);
  const iAmPayee = pay?.id === me.id || (!!pay && member?.linked_with === pay.id);
  const link = iAmPayee ? null : cashAppLink(i.amount, pay);
  if (i.personalId) {
    let h = `<h2>${esc(i.name)}</h2><div class="card"><div class="sub">Your bill</div><div class="big">${money(i.amount)}</div>
      <div class="sub">${i.paid ? "Paid ✓" : dueLabel(i.due)}</div>`;
    h += i.paid ? `<button class="btn ghost" data-pay="undo" style="color:var(--red)">Undo — not paid yet</button>`
      : `<button class="btn" data-pay="direct">Mark paid</button>`;
    h += payBox(i.info);
    h += viewBillButton(i.info, i.name);
    h += `<button class="btn ghost" data-back="1">Back</button><div class="err" id="shareErr"></div></div>`;
    $("tab-board").innerHTML = h;
    window.scrollTo(0, 0);
    $("tab-board").querySelectorAll("[data-pay]").forEach((b) => b.addEventListener("click", () => markShare(i, b.dataset.pay)));
    $("tab-board").querySelector("[data-back]").addEventListener("click", loadBoard);
    return;
  }
  let h = `<h2>${esc(i.name)}</h2><div class="card">
    <div class="sub">Your share</div><div class="big">${money(i.amount)}</div>
    <div class="sub">${i.paid ? (i.confirmed ? "Your share paid ✓ · confirmed" : "Your share paid · " + esc(methodLabel(i.method, i.info))) : dueLabel(i.due)}</div>
    <div class="sub" style="margin-top:6px">Total bill ${money(i.billAmount)} · ${i.info?.paid ? `<span style="color:var(--paid)">paid to the company ✓</span>` : "not paid to the company yet"}</div>`;
  const canPayBill = !i.info?.paid && canManage() && payeeFor(i.info)?.id === me.id;
  if (!i.paid) {
    if (link) h += `<a class="btn" href="${esc(link)}" target="_blank" rel="noopener" style="display:flex;align-items:center;justify-content:center;text-decoration:none;background:#00D64F;color:#04210F">Pay ${money(i.amount)} with Cash App</a>
      <div class="sub center" style="margin-top:6px">Opens Cash App to ${esc(pay.display_name)}. Come back and tap "I paid with Cash App".</div>`;
    else if (!iAmPayee && pay) h += `<div class="sub" style="margin-top:10px">${esc(pay.display_name)} hasn't added a Cash App tag yet (Me tab), so the Cash App button is hidden.</div>`;
    if (!iAmPayee) {
      h += `<button class="btn ghost" data-pay="cashapp">I paid with Cash App</button>`;
      h += `<button class="btn ghost" data-pay="to_admin">I paid ${esc(pay?.display_name ?? "admin")}</button>`;
    }
    const partner = people[member?.linked_with];
    if (partner) h += `<div class="sub" style="margin-top:10px">🔗 You and ${esc(partner.display_name)} share money — marking yours also marks ${esc(partner.display_name)}'s.</div>`;
    // autopay (P28): nobody pays the company; the person being paid just marks their own share
    if (i.info?.autopay) { if (iAmPayee) h += `<button class="btn" data-pay="direct">Mark my share paid</button>`; }
    else h += `<button class="btn ghost" data-pay="direct">I paid the company directly</button>`;
  } else if (!i.confirmed) {
    h += `<button class="btn ghost" data-pay="undo" style="color:var(--red)">Undo — I haven't paid this yet</button>`;
  }
  if (canPayBill) h += `<button class="btn" id="payWholeBill" style="margin-top:12px">${i.info?.autopay ? "The bill came out — mark it paid" : "I paid the whole bill — mark it paid"}</button>`;
  const sibs = boardItems.filter((x) => !x.paid && x !== i && groupKey(x) === groupKey(i)).sort((a, b) => a.due.localeCompare(b.due));
  if (sibs.length) h += `<div class="card" style="margin-top:12px"><div class="sub" style="margin:0 0 6px">Also unpaid for ${esc(i.name)}</div>` +
    sibs.map((x) => `<button type="button" class="btn ghost" data-sib="${x.shareId ? "s:" + x.shareId : "p:" + x.personalId}" style="margin-top:6px">${esc(dueLabel(x.due))} · ${money(x.amount)} — open</button>`).join("") + `</div>`;
  const seeAll = iAmPayee || canManage();
  if (seeAll) h += `<div id="sharePeople" style="margin-top:14px"></div>`;
  h += payBox(i.info);
  h += viewBillButton(i.info, i.name);
  h += `<button class="btn ghost" data-back="1">Back</button><div class="err" id="shareErr"></div></div>`;
  $("tab-board").innerHTML = h;
  window.scrollTo(0, 0);
  $("tab-board").querySelectorAll("[data-pay]").forEach((b) => b.addEventListener("click", () => markShare(i, b.dataset.pay)));
  $("tab-board").querySelector("[data-back]").addEventListener("click", loadBoard);
  $("payWholeBill")?.addEventListener("click", async () => {
    if (!confirm(`Mark ${i.name} (${money(i.billAmount)}) as paid to the company?` + (i.info?.repeat_kind && i.info.repeat_kind !== "none" ? " The next one will be added." : ""))) return;
    const { error } = await db.from("bills").update({ paid: true, paid_on: localISO() }).eq("id", i.billId);
    if (error) return ($("shareErr").textContent = "Couldn't save: " + error.message);
    loadBoard();
  });
  $("tab-board").querySelectorAll("[data-sib]").forEach((b) => b.addEventListener("click", () => {
    const x = boardItems.find((y) => (y.shareId ? "s:" + y.shareId : "p:" + y.personalId) === b.dataset.sib);
    if (x) openShare(x);
  }));
  if (seeAll) paintSharePeople(i);
}

// P33: on the bill screen, whoever gets paid sees everyone's share (same lines as the Bills tab)
async function paintSharePeople(i) {
  const { data } = await db.from("bill_share_amounts").select("id,member_id,share_amount,paid,paid_method,confirmed").eq("bill_id", i.billId);
  const el = $("sharePeople");
  if (!el || !data) return;
  const pay = payeeFor(i.info);
  el.innerHTML = `<div class="sub" style="margin:0 0 4px">Everyone's share</div>` + data.filter((s) => people[s.member_id]).map((s) => {
    const p = people[s.member_id];
    const self = pay && p.id === pay.id;
    let st;
    if (s.paid && (s.confirmed || self)) st = `<span style="color:var(--paid)">${self ? "paid ✓" : `received ✓ · ${esc(methodLabel(s.paid_method, i.info))}`}</span>`;
    else if (s.paid) st = `<span class="soon">says paid · ${esc(methodLabel(s.paid_method, i.info))}</span>` +
      (canManage() ? ` <button type="button" class="chip" data-okpay="${s.id}" style="border:0;min-height:30px;margin-left:6px;color:var(--accent)">Confirm ✓</button>` : "");
    else st = `<span class="sub" style="margin:0">not yet</span>`;
    return `<div style="font-size:15px;margin-top:4px"><b style="color:${esc(p.color)}">${esc(p.display_name)}</b> ${money(s.share_amount)} — ${st}</div>`;
  }).join("");
  el.querySelectorAll("[data-okpay]").forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true; b.textContent = "Saving…";
    const { error } = await db.from("bill_shares").update({ confirmed: true }).eq("id", b.dataset.okpay);
    if (error) { b.disabled = false; b.textContent = "Couldn't save — try again"; return; }
    paintSharePeople(i);
  }));
}

async function markShare(i, how) {
  if (i.personalId) {
    const { error } = await db.from("bills").update({ paid: how !== "undo" }).eq("id", i.personalId);
    if (error) return ($("shareErr").textContent = "Couldn't save: " + error.message);
    return loadBoard();
  }
  const fields = how === "undo"
    ? { paid: false, paid_on: null, paid_method: null }
    : { paid: true, paid_on: localISO(), paid_method: how };
  // the admin or a bill manager paying their own share needs no confirming
  if (how !== "undo" && canManage()) fields.confirmed = true;
  const { error } = await db.from("bill_shares").update(fields).eq("id", i.shareId);
  if (error) return ($("shareErr").textContent = "Couldn't save: " + error.message);
  loadBoard();
}

$("tab-board").addEventListener("click", async (e) => {
  const billLink = e.target.closest("[data-billid]");
  if (billLink) { e.preventDefault(); return openBillById(billLink.dataset.billid); }
  const addLink = e.target.closest("[data-addlink]");
  if (addLink) { e.preventDefault(); return editBillById(addLink.dataset.addlink); }
  const helpRow = e.target.closest("[data-help]");
  if (helpRow) { const b = helpBills.find((x) => x.id === helpRow.dataset.help); if (b) openHelp(b); return; }
  if (e.target.closest("[data-addev]")) { e.preventDefault(); return openEvent({}); }
  if (e.target.closest("[data-addph]")) { e.preventDefault(); pickPurpose = e.target.closest("[data-addph]").dataset.addph === "background" ? "background" : "family"; return photoPicker.click(); }
  if (e.target.closest("[data-allph]")) { e.preventDefault(); return openAllPhotos(); }
  const phBtn = e.target.closest("[data-ph]");
  if (phBtn) { const r = photoRows.find((x) => x.id === phBtn.dataset.ph); if (r) openPhoto(r); return; }
  if (e.target.closest("[data-allev]")) { e.preventDefault(); return openMonth(localISO().slice(0, 8) + "01"); }
  const dayCell = e.target.closest("[data-day]");
  if (dayCell) { e.preventDefault(); return openMonth(dayCell.dataset.day.slice(0, 8) + "01", dayCell.dataset.day); }
  const mNav = e.target.closest("[data-mnav]");
  if (mNav) { e.preventDefault(); return openMonth(mNav.dataset.mnav); }
  if (e.target.closest("[data-addon]")) { e.preventDefault(); const d = e.target.closest("[data-addon]").dataset.addon; return openEvent({ starts_at: new Date(d + "T12:00:00").toISOString() }); }
  const evRow = e.target.closest("[data-ev]");
  if (evRow) {
    const ev = weekEvents.find((x) => x.id === evRow.dataset.ev);
    if (ev && ev.source === "phone") alert(`This comes from ${people[ev.member_id]?.display_name ?? "their"}'s phone calendar. Change it there; the board picks it up within an hour.`);
    else if (ev && canEditEvent(ev)) openEvent(ev);
    return;
  }
  const row = e.target.closest("[data-card]");
  if (row) {
    if (row.classList.contains("wcard") && !row.classList.contains("out")) {   // P79: first tap pulls it out of the pocket
      bringForward(row);
      return;
    }
    const key = row.dataset.card;
    const i = boardItems.find((x) => (x.shareId ? "s:" + x.shareId : "p:" + x.personalId) === key);
    if (i) openShare(i);
    return;
  }
  const c = e.target.closest("[data-confirm]");
  if (c) {
    c.disabled = true;
    const { error } = await db.from("bill_shares").update({ confirmed: true }).eq("id", c.dataset.confirm);
    if (error) { c.disabled = false; alert("Couldn't confirm: " + error.message); return; }
    loadBoard();
  }
});

function dueLabel(iso) {
  const d = daysUntil(iso);
  if (d < 0) return `Overdue ${-d}d`;
  if (d === 0) return "Due today";
  if (d === 1) return "Due tomorrow";
  return "Due " + fmtDate(iso);
}

// ---------- notes ----------
function fillNoteTo() {
  const opts = [`<option value="">Everyone</option>`];
  for (const p of Object.values(people)) {
    if (p.id !== me.id && p.role !== "display") opts.push(`<option value="${p.id}">${esc(p.display_name)}</option>`);
  }
  $("noteTo").innerHTML = opts.join("");
}

$("noteForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("noteErr").textContent = "";
  const to = $("noteTo").value || null;
  const priv = $("notePrivate").checked;
  if (priv && !to) { $("noteErr").textContent = "Pick a person for a private note."; return; }
  const { data: posted, error } = await db.from("notes").insert({
    author_id: me.id, to_member: to, body: $("noteBody").value.trim(), pinned: $("notePin").checked, private: priv,
  }).select("id").single();
  const notifyNote = () => posted?.id && db.functions.invoke("notify", { body: { type: "note", note_id: posted.id } }).catch(() => {});
  if (error) { $("noteErr").textContent = "Couldn't post: " + error.message; return; }
  notifyNote();
  $("noteBody").value = ""; $("notePin").checked = false; $("notePrivate").checked = false;
  loadNotes();
});

// P68: notes look like Post-it notes - each person's in a light version of their own color
function postitColor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!m) return "#F7D774";
  const n = parseInt(m[1], 16), mix = (c) => Math.round(c + (255 - c) * 0.6);
  return `rgb(${mix(n >> 16)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
}
async function loadNotes() {
  const { data, error } = await db.from("notes").select("id,body,pinned,private,created_at,author_id,to_member,seen_at").order("pinned", { ascending: false }).order("created_at", { ascending: false }).limit(40);
  if (error) { $("noteList").innerHTML = `<div class="card sub">Couldn't load notes.</div>`; return; }
  $("noteList").className = "notegrid";
  $("noteList").innerHTML = (data || []).map((n, k) => {
    const a = people[n.author_id];
    const to = n.to_member ? people[n.to_member]?.display_name ?? "?" : "Everyone";
    const when = n.pinned ? "Pinned" : new Date(n.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const mine = n.author_id === me.id || member?.role === "admin";
    return `<div class="pnote" style="background:${postitColor(a?.color)};transform:rotate(${k % 2 ? 1.2 : -1.2}deg)"><div class="note-head"><span style="font-weight:800;text-transform:uppercase">${esc(a?.display_name ?? "Someone")} → ${esc(to)}${n.private ? " 🔒" : ""}</span>
      <span class="sub" style="margin:0">${when}</span></div><div class="note-body">${esc(n.body)}</div>
      ${n.seen_at ? `<div class="sub paid" style="margin-top:6px">Seen on TV ✓ · ${new Date(n.seen_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })} — no longer shown on the TV</div>` : ""}
      ${mine ? `<button class="chip" data-del="${n.id}" style="margin-top:10px;border:0;min-height:32px">Delete</button>` : ""}</div>`;
  }).join("") || `<div class="card sub" style="grid-column:1/-1">No notes yet.</div>`;
  document.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", async () => {
    if (!confirm("Delete this note?")) return;
    await db.from("notes").delete().eq("id", b.dataset.del);
    loadNotes();
  }));
}

// ---------- phone notifications (P18) ----------
const PUSH_PUBLIC_KEY = "BE8uAPmnmhXH3lk6OjtteGk3hDbXGkbUrIZaaj-KVHh_W6Y7enIVK3UoordOqoqjqUKkaniuHC_R8OvP-699Xlg";
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
function keyBytes(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
async function pushSub() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}
async function paintPush() {
  const show = (id, on) => $(id).classList.toggle("hidden", !on);
  $("pushErr").textContent = "";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    $("pushState").textContent = isIOS && !isInstalled()
      ? "On iPhone, first add the app to your Home Screen (Share button > Add to Home Screen), open it from there, then come back here."
      : "This phone's browser can't do notifications. Try Chrome, or add the app to your home screen.";
    show("pushOn", false); show("pushTest", false); show("pushOff", false);
    return;
  }
  const sub = await pushSub();
  if (sub && Notification.permission === "granted") {
    $("pushState").textContent = "Notifications are on for this phone: bills due tomorrow, today and late, bank alerts, reminders, and notes for you.";
    show("pushOn", false); show("pushTest", true); show("pushOff", true);
  } else if (Notification.permission === "denied") {
    $("pushState").textContent = "Notifications are blocked for this app. Turn them on in your phone's settings for this app/site, then come back.";
    show("pushOn", false); show("pushTest", false); show("pushOff", false);
  } else {
    $("pushState").textContent = "Get a heads-up when a bill is due, when it's overdue, when someone sends you a reminder, or leaves you a note.";
    show("pushOn", true); show("pushTest", false); show("pushOff", false);
  }
}
$("pushOn").addEventListener("click", async () => {
  $("pushErr").textContent = "";
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return paintPush();
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUSH_PUBLIC_KEY) });
    const j = sub.toJSON();
    const { error } = await db.from("push_subscriptions").upsert({ member_id: me.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }, { onConflict: "endpoint" });
    if (error) throw error;
    await paintPush();
  } catch (e) {
    $("pushErr").textContent = "Couldn't turn on notifications: " + (e?.message || e);
  }
});
$("pushTest").addEventListener("click", async () => {
  $("pushErr").textContent = "Sending…";
  const { data, error } = await db.functions.invoke("notify", { body: { type: "test" } });
  $("pushErr").textContent = error ? "Couldn't send the test: " + error.message : data?.sent ? "Sent — it should pop up in a few seconds." : "Nothing was sent. Try turning notifications off and on again.";
});
$("pushOff").addEventListener("click", async () => {
  const sub = await pushSub();
  if (sub) { await db.from("push_subscriptions").delete().eq("endpoint", sub.endpoint); await sub.unsubscribe(); }
  paintPush();
});

// ---------- my own reminder time (P65 + database v43) ----------
// Bill reminders and bank alerts wait for this hour (Michigan time); notes and reminders someone sends come right away.
const hourText = (h) => (h === 0 ? "12 midnight" : h === 12 ? "12 noon" : (h % 12) + (h < 12 ? " AM" : " PM"));
function paintRemindHint(h) {
  $("remindHint").textContent = "Bill reminders (due tomorrow, due today, late) and bank alerts come around this time each day. "
    + "Notes and reminders someone sends you still come right away."
    + (h < 7 ? " The bank is checked about 6:40 AM, so with a time this early, bank alerts come the next day." : "");
}
async function fillRemindHour() {
  const { data, error } = await db.from("members").select("remind_hour").eq("id", me.id).single();
  if (error) return $("remindBox").classList.add("hidden");   // database v43 not run yet
  const cur = data?.remind_hour ?? 9;
  $("remindHour").innerHTML = Array.from({ length: 24 }, (_, h) =>
    `<option value="${h}" ${h === cur ? "selected" : ""}>${hourText(h)}${h === 9 ? " (standard)" : ""}</option>`).join("");
  paintRemindHint(cur);
  $("remindBox").classList.remove("hidden");
}
$("remindHour").addEventListener("change", async () => {
  const h = Number($("remindHour").value);
  $("remindErr").textContent = "";
  $("remindHour").disabled = true;
  const { error } = await db.from("members").update({ remind_hour: h }).eq("id", me.id);
  $("remindHour").disabled = false;
  $("remindErr").style.color = error ? "" : "var(--paid)";
  $("remindErr").textContent = error ? "Couldn't save: " + error.message : `✓ Saved - your reminders now come around ${hourText(h)}.`;
  paintRemindHint(h);
});

// ---------- P94: Business tools switch (members.business_tools; empty = on for people who own a business) ----------
let bizTools = true, bizToolsReady = Promise.resolve();
const sameMoneyId = (id) => !!id && (id === me.id || id === member?.linked_with);
async function loadBizTools() {
  const [{ data, error }, { count }] = await Promise.all([
    db.from("members").select("business_tools").eq("id", me.id).single(),
    db.from("businesses").select("id", { count: "exact", head: true }).eq("owner_id", me.id),
  ]);
  if (error) { bizTools = true; return $("bizToolsBox").classList.add("hidden"); }   // database v45 not run yet
  bizTools = data?.business_tools ?? (count || 0) > 0;
  $("bizToolsOn").checked = bizTools;
  $("bizToolsBox").classList.remove("hidden");
}
$("bizToolsOn").addEventListener("change", async () => {
  const on = $("bizToolsOn").checked;
  $("bizToolsOn").disabled = true;
  const { error } = await db.from("members").update({ business_tools: on }).eq("id", me.id);
  $("bizToolsOn").disabled = false;
  $("bizToolsErr").style.color = error ? "" : "var(--paid)";
  if (error) { $("bizToolsOn").checked = !on; return ($("bizToolsErr").textContent = "Couldn't save: " + error.message); }
  bizTools = on;
  $("bizToolsErr").textContent = on ? "✓ Tax report and My businesses are in your Wallet." : "✓ Hidden. You can still mark receipts for a family business.";
});

// ---------- my phone calendar (P27): Google / iPhone calendar link, copied in by the notify function ----------
let calLink = null;
async function paintCal() {
  const { data: l } = await db.from("calendar_links").select("ics_url,busy_only,last_sync,last_count,last_error").eq("member_id", me.id).maybeSingle();
  calLink = l || null;
  const show = (id, on) => $(id).classList.toggle("hidden", !on);
  show("calForm", !calLink); show("calSave", !calLink); show("calSync", !!calLink); show("calUnlink", !!calLink);
  $("calBusy").checked = !!calLink?.busy_only;
  if (!calLink) $("calState").textContent = "Link the calendar on your phone so your appointments show on the family board and the TVs. It checks for changes every hour.";
  else if (calLink.last_error) $("calState").innerHTML = `Linked, but the last check didn't work: <span style="color:var(--red)">${esc(calLink.last_error)}</span>`;
  else $("calState").textContent = calLink.last_sync
    ? `Linked ✓ · ${calLink.last_count ?? 0} entries in the next 90 days · checked ${agoText(calLink.last_sync)}. Checks again every hour.`
    : "Linked ✓ · first check coming up.";
}
async function runCalSync() {
  $("calErr").textContent = "Reading your calendar…";
  const { data, error } = await db.functions.invoke("notify", { body: { type: "calsync" } });
  $("calErr").textContent = error ? "Couldn't check the calendar: " + error.message
    : data?.error ? "Couldn't read it: " + data.error
    : `Done — ${data?.count ?? 0} entries are on the family board.`;
  await paintCal();
}
$("calSave").addEventListener("click", async () => {
  const url = $("calUrl").value.trim();
  if (!/^(https?|webcal):\/\/\S+$/i.test(url)) return ($("calErr").textContent = "Paste the whole link. It starts with https:// or webcal://");
  $("calErr").textContent = "Saving…";
  const { error } = await db.from("calendar_links").upsert({ member_id: me.id, ics_url: url, busy_only: $("calBusy").checked }, { onConflict: "member_id" });
  if (error) return ($("calErr").textContent = "Couldn't save: " + error.message);
  $("calUrl").value = "";
  await runCalSync();
});
$("calSync").addEventListener("click", runCalSync);
$("calBusy").addEventListener("change", async () => {
  if (!calLink) return;
  const { error } = await db.from("calendar_links").update({ busy_only: $("calBusy").checked }).eq("member_id", me.id);
  if (error) return ($("calErr").textContent = "Couldn't save: " + error.message);
  await runCalSync();
});
$("calUnlink").addEventListener("click", async () => {
  if (!confirm("Unlink your phone calendar? Its entries come off the family board.")) return;
  $("calErr").textContent = "Unlinking…";
  const { error } = await db.functions.invoke("notify", { body: { type: "calunlink" } });
  $("calErr").textContent = error ? "Couldn't unlink: " + error.message : "Unlinked.";
  await paintCal();
});

// ---------- shared money (P31): the admin links two people who share a bank account ----------
function paintLinks() {
  $("linkBox").classList.toggle("hidden", member?.role !== "admin");
  if (member?.role !== "admin") return;
  const fam = familyList();
  $("linkRows").innerHTML = fam.map((p) => `<div class="split-row" style="grid-template-columns:1fr 170px">
      <span style="color:${esc(p.color)};font-weight:600">${esc(p.display_name)} shares money with</span>
      <select data-link="${p.id}"><option value="">nobody</option>${fam.filter((q) => q.id !== p.id).map((q) =>
        `<option value="${q.id}" ${p.linked_with === q.id ? "selected" : ""}>${esc(q.display_name)}</option>`).join("")}</select></div>`).join("");
  $("linkRows").querySelectorAll("[data-link]").forEach((sel) => sel.addEventListener("change", async () => {
    const a = sel.dataset.link, b = sel.value || null;
    $("linkErr").textContent = "Saving…";
    const { error } = await db.rpc("set_money_link", { a, b });
    if (error) return ($("linkErr").textContent = "Couldn't save: " + error.message);
    const { data: rows } = await db.from("members").select("id,linked_with");
    (rows || []).forEach((r) => { if (people[r.id]) people[r.id].linked_with = r.linked_with; });
    $("linkErr").style.color = "var(--paid)";
    $("linkErr").textContent = b ? `Linked ✓ ${people[a].display_name} and ${people[b].display_name}.` : `${people[a].display_name} isn't linked to anyone now.`;
    setTimeout(() => { $("linkErr").textContent = ""; $("linkErr").style.color = ""; }, 4000);
    paintLinks();
  }));
}

// ---------- bank balances + transactions (P36, SimpleFIN, view only) ----------
const VIS = { owner: "Only the owner", admin: "Owner + admin", everyone: "Everyone" };
const acctLabel = (a) => [a.org_name, a.name].filter(Boolean).join(" · ") || "Account";
async function fillBankBox() {
  const el = $("bankBox") || document.createElement("div");   // P47: the old list lower down is gone
  const { data } = await db.from("bank_accounts").select("id,org_name,name,balance,available,balance_date,owner_id,co_owner_id").eq("hidden", false).order("org_name");
  if (!data?.length) return;
  // P44: a strip near the top so the bank is easy to find
  const strip = $("bankStrip");
  if (strip) {
    // P91: my own accounts up front; the family's behind a button
    const mineA = data.filter(myAcct), famA = data.filter((a) => !myAcct(a));
    const total = mineA.reduce((t, a) => t + Number(a.balance || 0), 0);
    strip.innerHTML = `<div class="card row" id="bsAccts" style="padding:10px 14px;margin-top:10px;cursor:pointer">
      <div class="grow"><div class="sub" style="margin:0">${mineA.length ? `My bank · ${mineA.length} account${mineA.length === 1 ? "" : "s"} · tap to see them` : "No accounts of your own linked"}</div><div style="font-size:20px;font-weight:700">${mineA.length ? money(total) : "—"}</div></div>
      <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end"><button class="stitchbtn" id="bsSpend">Spending ›</button>
      ${famA.length ? `<button class="stitchbtn" id="bsFam">Family's ›</button>` : ""}</div></div>`;
    $("bsAccts").addEventListener("click", (e) => { if (!e.target.closest("#bsSpend") && !e.target.closest("#bsFam")) openBankList(data); });
    $("bsFam")?.addEventListener("click", (e) => { e.stopPropagation(); openBankList(data, true); });
    $("bsSpend").addEventListener("click", (e) => { e.stopPropagation(); openSpending(0); });
  }
  el.innerHTML = `<h2 class="row" style="justify-content:space-between">Bank balances <a href="#" data-spend="1" class="hlink">Spending ›</a></h2>` + data.map((a) => `<div class="card row" data-acct="${esc(a.id)}" style="cursor:pointer">
      <div class="grow"><div class="name">${esc(acctLabel(a))}</div>
      <div class="sub" style="margin:0">${a.co_owner_id ? esc([people[a.owner_id]?.display_name, people[a.co_owner_id]?.display_name].filter(Boolean).join(" & ")) + " · joint · " : a.owner_id && a.owner_id !== me.id ? esc(people[a.owner_id]?.display_name ?? "") + " · " : ""}${a.balance_date ? "as of " + esc(agoText(a.balance_date)) : ""}${a.available != null && a.available !== a.balance ? ` · available ${money(a.available)}` : ""}</div></div>
      <div class="amt" style="${Number(a.balance) < 0 ? "color:var(--red)" : ""}">${money(a.balance)}</div></div>`).join("");
  el.querySelectorAll("[data-acct]").forEach((r) => r.addEventListener("click", () => openBankAccount(data.find((a) => a.id === r.dataset.acct))));
  el.querySelector("[data-spend]")?.addEventListener("click", (e) => { e.preventDefault(); openSpending(0); });
}
// P39/P40: "From your bank" - a bill that came out, or money that came in for someone's share.
// Cash App doesn't say who sent it, so one payment can fit several shares: the phone asks whose it is.
// Nothing changes until a button is tapped.
async function fillBankSuggestions() {
  const el = $("bankSugs");
  if (!el) return;
  const [{ data }, { data: rec }, { data: low }] = await Promise.all([
    db.from("bank_matches").select("id,kind,title,detail,account_id,tx_id,posted").eq("status", "new").order("posted", { ascending: false }).limit(20),
    // P41: regular charges that aren't bills yet, and ones whose price just went up
    db.from("bank_recurring").select("id,name,cadence,amount,prev_amount,day_of_month,next_date,known_bill,status,price_up_seen")
      .or("and(status.eq.new,known_bill.eq.false),price_up_seen.eq.false").order("amount", { ascending: false }).limit(8),
    // P42: is the next week's bills more than the spending money? (worked out after each bank check)
    db.from("low_balance").select("short,detail,updated_at").eq("member_id", me.id).maybeSingle(),
  ]);
  const lowOn = low && Number(low.short) > 0 && Date.now() - new Date(low.updated_at).getTime() < 36 * 3600000;
  if (!data?.length && !rec?.length && !lowOn) return (el.innerHTML = "");
  const groups = [];
  const byTx = {};
  for (const x of data) {
    const key = x.kind + "|" + x.account_id + "|" + x.tx_id;
    if (!byTx[key]) { byTx[key] = { kind: x.kind, detail: x.detail, items: [] }; groups.push(byTx[key]); }
    byTx[key].items.push(x);
  }
  const ups = (rec || []).filter((r) => !r.price_up_seen);
  const news = (rec || []).filter((r) => r.price_up_seen && r.status === "new" && !r.known_bill);
  const every = { monthly: "monthly", biweekly: "every 2 weeks", weekly: "weekly" };
  const ord = (n) => n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");
  const recHtml = ups.map((r) => `<div class="card" style="border:1px solid var(--red)">
      <div style="font-weight:600">${esc(r.name)} went up ${money(Number(r.amount) - Number(r.prev_amount))}</div>
      <div class="sub" style="margin:4px 0 8px">Was ${money(r.prev_amount)}, now ${money(r.amount)} · ${every[r.cadence] || r.cadence}</div>
      <button class="btn ghost" data-recok="${r.id}" style="margin:0">Got it</button></div>`).join("") +
    news.map((r) => `<div class="card" style="border:1px solid var(--accent)">
      <div style="font-weight:600">${esc(r.name)} · ${money(r.amount)} ${every[r.cadence] || r.cadence}${r.cadence === "monthly" && r.day_of_month ? " around the " + ord(r.day_of_month) : ""} — add as a bill?</div>
      <div class="sub" style="margin:4px 0 8px">Found in your bank as a regular charge. Next one about ${esc(fmtDate(r.next_date))}.</div>
      <button class="btn" data-recadd="${r.id}" data-house="0" style="margin:0 0 8px">Add as my bill</button>
      ${canManage() ? `<button class="btn ghost" data-recadd="${r.id}" data-house="1" style="margin:0 0 8px">Add as a household bill</button>` : ""}
      <button class="btn ghost" data-recno="${r.id}" style="margin:0">Not a bill</button></div>`).join("");
  const lowHtml = lowOn ? `<div class="card" style="border:1px solid var(--red);background:rgba(255,90,90,.08)">
      <div style="font-weight:700;color:var(--red)">Heads up: ${money(low.short)} short this week</div>
      <div class="sub" style="margin:4px 0 0">${esc(low.detail || "")}</div>
      <div class="sub" style="margin:6px 0 0">Checked ${esc(agoText(low.updated_at))}. Money people owe you for shares isn't counted until it comes in.</div></div>` : "";
  el.innerHTML = `<h2>From your bank</h2>` + lowHtml + recHtml + groups.slice(0, 6).map((g) => {
    if (g.kind === "bill_paid") {
      const x = g.items[0];
      return `<div class="card" style="border:1px solid var(--accent)"><div style="font-weight:600">${esc(x.title)} — mark it paid?</div>
        <div class="sub" style="margin:4px 0 8px">${esc(x.detail || "")}</div>
        <div class="row" style="gap:8px"><button class="btn" data-sug="${x.id}" data-yes="1" style="margin:0">Yes, mark it paid</button>
        <button class="btn ghost" data-sugno="${g.items.map((y) => y.id).join(",")}" style="margin:0">No, not this</button></div></div>`;
    }
    const one = g.items.length === 1;
    return `<div class="card" style="border:1px solid var(--accent)">
      <div style="font-weight:600">${one ? esc(g.items[0].title) + "?" : "Whose share is this?"}</div>
      <div class="sub" style="margin:4px 0 8px">${esc(g.detail || "")}</div>
      ${g.items.map((y) => `<button class="btn" data-sug="${y.id}" data-yes="1" style="margin:0 0 8px">${one ? "Yes, received" : esc(y.title)}</button>`).join("")}
      <button class="btn ghost" data-sugno="${g.items.map((y) => y.id).join(",")}" style="margin:0">${one ? "No, not this" : "None of these"}</button></div>`;
  }).join("");
  el.querySelectorAll("[data-sug]").forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true;
    const { error } = await db.rpc("bank_match_answer", { p_match: b.dataset.sug, p_yes: true });
    if (error) { b.disabled = false; return alert("Couldn't save: " + error.message); }
    loadBoard();
  }));
  el.querySelectorAll("[data-recok]").forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true;
    await db.rpc("bank_recurring_answer", { p_id: b.dataset.recok, p_action: "seen" });
    loadBoard();
  }));
  el.querySelectorAll("[data-recno]").forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true;
    await db.rpc("bank_recurring_answer", { p_id: b.dataset.recno, p_action: "ignored" });
    loadBoard();
  }));
  el.querySelectorAll("[data-recadd]").forEach((b) => b.addEventListener("click", async () => {
    const r = (rec || []).find((x) => x.id === b.dataset.recadd);
    if (!r) return;
    b.disabled = true;
    await db.rpc("bank_recurring_answer", { p_id: r.id, p_action: "added" });
    // open the bill editor filled in - check it and tap Save
    const pre = { name: r.name, amount: Number(r.amount), due_date: r.next_date, repeat_kind: r.cadence, show_on_board: true };
    if (b.dataset.house !== "1") pre.owner_id = me.id;
    document.querySelector('nav button[data-tab="bills"]').click();
    await new Promise((ok) => setTimeout(ok, 900));
    openEditor(pre, []);
  }));
  el.querySelectorAll("[data-sugno]").forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true;
    for (const id of b.dataset.sugno.split(",")) await db.rpc("bank_match_answer", { p_match: id, p_yes: false });
    loadBoard();
  }));
}

// ---------- spending totals (P43): this month / last month by category, search, budgets ----------
// P52: per store (remembered): category, Must have / Need / Want, Personal or Business (which person's business
// + tax category), ✓ Monthly on Bills/Subscriptions stores (sets that budget). One charge can differ from its store.
const SPEND_CATS = [
  ["Groceries", /\b(meijer|kroger|aldi|family fare|spartan|save a lot|gordon food|walmart grocery|sam'?s club|sam s club|costco|food ?lion|grocery|supermarket|iga|d ?w fresh|harding|witbeck)/],
  ["Gas", /\b(shell|speedway|marathon|bp|mobil|citgo|sunoco|exxon|circle k|admiral|clark|valero|fuel|gas|gas station|holiday|ez ?mar|food mart|kwik|quick ?stop)\b/],
  ["Eating out", /(\b(mcdonald|wendy|taco bell|burger|subway|domino|little caesar|starbucks|tim horton|kfc|culver|applebee|restaurant|grill|cafe|doordash|grubhub|uber ?eats|arby|dairy queen|sonic|chick fil|panera|biggby|dunkin|jimmy john|olive garden|buffalo wild|five guys|qdoba|chipotle|tavern|diner|pub)|pizza)/],
  ["Apps & software", /\b(anthropic|openai|chatgpt|google play|google one|apple ?com|itunes|microsoft|adobe|elevenlabs|spectora|dropbox|icloud|canva|zoom|quickbooks|intuit)/],
  ["Home & garden", /\b(menards|lowe|home depot|ace hardware|true value|hardware|lumber|garden|nursery)/],
  ["Pets", /\b(petco|petsmart|pet supplies|chewy|vet|veterinary|animal hospital)/],
  ["Shopping", /\b(amazon|target|walmart|ebay|etsy|tractor supply|dollar general|dollar tree|family dollar|best buy|kohl|tj maxx|marshalls|hobby lobby|joann|harbor freight|farm ?& ?home|family farm|shein|temu)/],
  ["Health & personal", /\b(cvs|walgreens|rite aid|pharmacy|doctor|dental|dentist|hospital|clinic|optical|vision|urgent care|medical|hair|salon|barber|nail|spa)\b/],
  ["Car", /\b(autozone|o ?reilly|advance auto|napa|jiffy|oil change|tire|car wash|auto parts|auto|repair|dmv|secretary of state)\b/],
  ["Insurance", /\b(insurance|geico|progressive|state farm|allstate|farmers ins|auto[- ]owners|frankenmuth|liberty mutual)\b/],
  ["Travel", /\b(hotel|motel|airbnb|marriott|hilton|airline|delta air|united air|southwest|spirit air|expedia|booking com|parking)\b/],
  ["Kids & school", /\b(school|tuition|daycare|childcare|scholastic|kids)\b/],
  ["Gifts & donations", /\b(church|donation|donate|charity|gofundme|red cross|salvation army|gift)\b/],
  ["Entertainment", /\b(netflix|spotify|hulu|disney|steam|playstation|xbox|nintendo|movie|theater|cinema|youtube|paramount|peacock|audible|kindle)/],
];
const SPEND_ORDER = ["Bills", "Subscriptions", "Groceries", "Gas", "Eating out", "Shopping", "Home & garden", "Apps & software", "Health & personal", "Car", "Insurance", "Kids & school", "Pets", "Travel", "Gifts & donations", "Entertainment", "Other"];
const SPEND_ALL = [...SPEND_ORDER, "Transfers & Cash App", "Not spending"];
// a starting guess for Must have / Need / Want when the store has no bill and nobody chose yet
const CAT_PR = { Groceries: "need", Gas: "need", "Health & personal": "need", Car: "need", Insurance: "must", "Kids & school": "need",
  "Eating out": "want", Shopping: "want", Entertainment: "want", Subscriptions: "want", "Apps & software": "want", "Gifts & donations": "want", Travel: "want", Pets: "need", "Home & garden": "need" };
// a starting tax category when a store is first marked Business (only if the business has that name)
const CAT_TAX = { "Apps & software": "Software and subscriptions", Subscriptions: "Software and subscriptions", Gas: "Car and truck", Car: "Car and truck",
  "Eating out": "Meals", Shopping: "Supplies", "Home & garden": "Supplies", Insurance: "Insurance", Travel: "Travel" };
const PR_LABEL = { must: "Must have", need: "Need", want: "Want" };
function merchantKey(t) {
  const raw = String(t.payee || t.description || "").toLowerCase()
    .replace(/\b(pos|ach|debit|purchase|card|visa|vis|recurring|payment|pmt|www|com|inc|llc|dbt|checkcard|sq|tst|web|id|ppd)\b/g, " ")
    .replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  return raw.split(" ").slice(0, 3).join(" ");
}
function spendCategory(t, ctx) {
  const key = merchantKey(t);
  if (ctx.rules[key]?.category) return ctx.rules[key].category;
  const txt = (String(t.payee || "") + " " + String(t.description || "")).toLowerCase();
  if (Number(t.amount) > 0) return "Money in";
  if (txt.trim() === "cash" || /(p2p|transfer|xfer|cash app|zelle|\bzel |venmo|atm |withdrawal|paypal transfer|cash out|nonpin)/.test(txt)) return "Transfers & Cash App";
  if (billFor(key, ctx)) return "Bills";
  if (ctx.subKeys.has(key)) return "Subscriptions";
  for (const [cat, re] of SPEND_CATS) if (re.test(txt)) return cat;
  return "Other";
}
function billFor(key, ctx) {
  const flat = key.replace(/ /g, "");
  return ctx.billList.find((b) => b.keys.some((k) => flat.includes(k))) || null;
}
// Must have / Need / Want for a store: my choice, else the matching bill's, else a guess by category
function storePriority(key, cat, ctx) {
  const r = ctx.rules[key];
  if (r?.priority) return { pr: r.priority, guess: false };
  const b = billFor(key, ctx);
  if (b) return { pr: b.priority || "need", guess: true };
  return { pr: CAT_PR[cat] || null, guess: true };
}
// Personal / Business for one charge, the same whoever looks: the charge's own mark, else the store rule of the
// account's owner, its joint owner, then mine, then my partner's.
function chargeUse(t, ctx) {
  const tag = ctx.tags[t.account_id + "|" + t.id];
  const real = (x) => x?.kind && !(x.kind === "business" && !x.business_id);   // a removed business = not set
  if (real(tag)) return { ...tag, src: "charge" };
  const key = merchantKey(t), a = ctx.accts[t.account_id] || {};
  for (const mid of [a.owner_id, a.co_owner_id, me.id, ctx.partner]) {
    const r = mid === me.id ? ctx.rules[key] : mid === ctx.partner ? ctx.pRules[key] : null;
    if (real(r)) return { kind: r.kind, business_id: r.business_id, tax_category: r.tax_category, src: mid === me.id ? "store" : "partner" };
  }
  return { kind: null };
}
const bizName = (id) => { const b = spendState.biz.find((x) => x.id === id); return b ? b.name + (b.owner_id !== me.id ? ` (${people[b.owner_id]?.display_name ?? "partner"})` : "") : "a business"; };
// P94: my own + my partner's businesses (the rest are other people's, open to the family for receipts)
const ownBiz = () => (spendState.biz || []).filter((b) => sameMoneyId(b.owner_id));
function useOptions(cur, withStore, family = false) {
  const st = spendState;
  const list = (st.biz || []).filter((b) => family || sameMoneyId(b.owner_id) || cur === "biz:" + b.id);
  return (withStore ? `<option value="" ${!cur ? "selected" : ""}>${withStore}</option>` : `<option value="" ${!cur ? "selected" : ""}>Personal or business?</option>`) +
    `<option value="personal" ${cur === "personal" ? "selected" : ""}>Personal</option>` +
    list.map((b) => `<option value="biz:${b.id}" ${cur === "biz:" + b.id ? "selected" : ""}>Business: ${esc(bizName(b.id))}</option>`).join("") +
    (bizTools ? `<option value="new">+ Add a business…</option>` : "");
}
const useVal = (u) => u?.kind === "business" && !u.business_id ? "" : u?.kind === "business" && u.business_id ? "biz:" + u.business_id : u?.kind === "personal" ? "personal" : "";
let spendState = { month: 0, open: null, q: "" };
async function openSpending(month) {
  $("tab-board").innerHTML = `<h2>Spending</h2><div class="sub">Loading…</div>`;
  window.scrollTo(0, 0);
  await loadSpendData(month);
  drawSpending();
}
async function loadSpendData(month) {   // P60: also used by the receipt pages
  spendState = { month: month ?? 0, open: null, q: "", store: null, who: spendState.who || "me" };
  const now = new Date();
  const from = localISO(new Date(now.getFullYear(), now.getMonth() - 3, 1));
  const [{ data: accts }, { data: txs }, { data: bills }, { data: rec }, { data: rules }, { data: budgets }, { data: biz }, { data: tags }] = await Promise.all([
    db.from("bank_accounts").select("id,name,org_name,hidden,owner_id,co_owner_id"),
    loadAllTx(from, "9999-12-31").then((d) => ({ data: d }), () => ({ data: [] })),   // P55: all rows, not just the first 1000
    db.from("bills").select("name,website,priority"),
    db.from("bank_recurring").select("merchant,status,known_bill"),
    db.from("bank_categories").select("member_id,merchant,category,priority,kind,business_id,tax_category,monthly"),
    db.from("bank_budgets").select("category,amount"),
    db.from("businesses").select("id,name,owner_id,tax_cats,family_receipts").order("created_at")
      .then((r) => (r.error ? db.from("businesses").select("id,name,owner_id,tax_cats").order("created_at") : r)),
    db.from("bank_tx_tags").select("account_id,tx_id,kind,business_id,tax_category,note,set_by,receipt_paths,posted,amount,payee"),
  ]);
  const ok = new Set((accts || []).filter((a) => !a.hidden && !/(bitcoin|stock|invest|crypto)/i.test(`${a.name || ""}`)).map((a) => a.id));
  const word = (x) => String(x || "").toLowerCase().replace(/[^a-z ]/g, "").split(" ")[0] || "";
  const site = (w) => String(w || "").toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, "").split(".")[0] || "";
  const billList = (bills || []).map((b) => ({ name: b.name, priority: b.priority, keys: [word(b.name), site(b.website)].filter((k) => k.length >= 4) })).filter((b) => b.keys.length);
  const partner = member?.linked_with || null;
  spendState.ctx = {
    rules: Object.fromEntries((rules || []).filter((r) => r.member_id === me.id).map((r) => [r.merchant, r])),
    pRules: Object.fromEntries((rules || []).filter((r) => partner && r.member_id === partner).map((r) => [r.merchant, r])),
    billList, partner,
    subKeys: new Set((rec || []).filter((r) => r.status !== "ignored" && !r.known_bill).map((r) => r.merchant)),
    accts: Object.fromEntries((accts || []).map((a) => [a.id, a])),
    tags: Object.fromEntries((tags || []).map((g) => [g.account_id + "|" + g.tx_id, g])),
  };
  spendState.biz = biz || [];
  spendState.budgets = Object.fromEntries((budgets || []).map((b) => [b.category, Number(b.amount)]));
  spendState.allTxs = (txs || []).filter((t) => ok.has(t.account_id));
}
// ✓ Monthly: the Bills (or Subscriptions) budget = the latest charge of every checked store in it
function autoBudget(cat) {
  const st = spendState, seen = new Set();
  let sum = 0, n = 0;
  for (const t of st.txs) {   // newest first
    const key = merchantKey(t);
    if (seen.has(key) || !st.ctx.rules[key]?.monthly || Number(t.amount) >= 0) continue;
    if (spendCategory(t, st.ctx) !== cat) continue;
    seen.add(key); sum += -Number(t.amount); n++;
  }
  return n ? Math.round(sum * 100) / 100 : undefined;
}
function budgetFor(cat) {
  const a = (cat === "Bills" || cat === "Subscriptions") ? autoBudget(cat) : undefined;
  return a !== undefined ? { amt: a, auto: true } : spendState.budgets[cat] !== undefined ? { amt: spendState.budgets[cat], auto: false } : null;
}
async function saveStoreRule(key, fields) {
  const st = spendState;
  const { error } = await db.from("bank_categories").upsert({ member_id: me.id, merchant: key, ...fields, updated_at: new Date().toISOString() }, { onConflict: "member_id,merchant" });
  if (error) { $("spendErr").textContent = "Couldn't save: " + error.message; return false; }
  st.ctx.rules[key] = { ...(st.ctx.rules[key] || { merchant: key, member_id: me.id }), ...fields };
  return true;
}
async function addBusiness() {
  const name = prompt("Name of the business (for example: Raines Home Inspection). It will be yours - other people mark their own.");
  if (!name || !name.trim()) return null;
  const { data, error } = await db.from("businesses").insert({ name: name.trim().slice(0, 60) }).select("id,name,owner_id,tax_cats").single();
  if (error) { alert("Couldn't add it: " + error.message); return null; }
  spendState.biz.push(data);
  return data;
}
// turn a Personal/Business pick into the saved fields (null = cancelled)
async function pickUse(val, cat) {
  if (val === "new") { const b = await addBusiness(); if (!b) return null; val = "biz:" + b.id; }
  if (val === "") return { kind: null, business_id: null, tax_category: null };
  if (val === "personal") return { kind: "personal", business_id: null, tax_category: null };
  const id = val.slice(4), b = spendState.biz.find((x) => x.id === id);
  const guess = CAT_TAX[cat];
  return { kind: "business", business_id: id, tax_category: guess && b?.tax_cats?.includes(guess) ? guess : null };
}
// P53: the last 3 full months (only months the bank history really covers) - for budget suggestions and "What could I cut?"
function fullMonths() {
  const st = spendState, now = new Date();
  const oldest = st.allTxs.reduce((m, t) => (t.posted && t.posted < m ? t.posted : m), "9999");
  const out = [];
  for (let i = 1; i <= 3; i++) {
    const a = new Date(now.getFullYear(), now.getMonth() - i, 1), b = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
    if (oldest <= new Date(a.getTime() + 7 * 86400000).toISOString()) out.push([a, b]);   // history starts within its first week
  }
  return out;
}
function monthlyAverages() {
  const st = spendState, months = fullMonths(), cats = {}, stores = {}, byMonth = {}, skipped = [], items = {};
  const monthOf = (t) => { const d = new Date(t.posted); return months.findIndex(([a, b]) => d >= a && d < b); };
  // P56: a big one-time charge ($500+, nothing similar at that store) would blow up the average - leave it out and say so
  const oneTime = (t) => {
    const amt = -Number(t.amount);
    if (amt < 500) return false;
    const k = merchantKey(t);
    return !st.txs.some((o) => o !== t && merchantKey(o) === k && Math.abs(-Number(o.amount) - amt) <= amt * 0.2);
  };
  for (const t of st.txs) {
    const mi = monthOf(t);
    if (mi < 0 || Number(t.amount) >= 0) continue;
    const c = spendCategory(t, st.ctx);
    if (!SPEND_ORDER.includes(c)) continue;
    const one = oneTime(t);
    (items[c] ??= []).push({ t, mi, oneTime: one });   // P57: the charges behind each suggestion
    if (one) { skipped.push({ t, cat: c }); continue; }
    cats[c] = (cats[c] || 0) - Number(t.amount);
    (byMonth[c] ??= months.map(() => 0))[mi] -= Number(t.amount);
    const k = merchantKey(t);
    (stores[k] ??= { key: k, name: t.payee || t.description || k, cat: c, total: 0, n: 0, pTotal: 0, pn: 0 });
    stores[k].total -= Number(t.amount); stores[k].n++;
    if (chargeUse(t, st.ctx).kind !== "business") { stores[k].pTotal -= Number(t.amount); stores[k].pn++; }   // business costs aren't "cuttable wants"
  }
  const n = Math.max(1, months.length);
  for (const c in cats) cats[c] /= n;
  for (const k in stores) { stores[k].avg = stores[k].total / n; stores[k].pAvg = stores[k].pTotal / n; }
  return { months: months.length, monthList: months, cats, byMonth, skipped, items, stores: Object.values(stores) };
}
// P57: Suggest my budgets - every charge behind each suggestion can be ticked (counts) or unticked (left out).
// Big one-time charges start unticked. The ticks only last while this page is open; Save keeps the budgets.
let sugState = null;
function openSuggestBudgets() {
  const av = monthlyAverages();
  sugState = { av, off: new Set(), open: new Set(), typed: {} };
  for (const c in av.items) for (const x of av.items[c]) if (x.oneTime) sugState.off.add(x.t.account_id + "|" + x.t.id);
  drawSuggestBudgets();
  window.scrollTo(0, 0);
}
function drawSuggestBudgets() {
  const st = spendState, sg = sugState, av = sg.av, n = Math.max(1, av.months);
  const round5 = (v) => Math.ceil(v / 5) * 5;
  const key = (x) => x.t.account_id + "|" + x.t.id;
  const calc = (c) => {
    const per = av.monthList.map(() => 0);
    for (const x of av.items[c] || []) if (!sg.off.has(key(x))) per[x.mi] -= Number(x.t.amount);
    return { avg: per.reduce((a, b) => a + b, 0) / n, per };
  };
  const mon = (i) => av.monthList[i][0].toLocaleDateString("en-US", { month: "short" });
  const cats = SPEND_ORDER.filter((c) => av.items[c] || st.budgets[c] !== undefined);
  const rows = cats.map((c) => {
    const auto = (c === "Bills" || c === "Subscriptions") ? autoBudget(c) : undefined;
    const { avg, per } = calc(c), list = av.items[c] || [];
    const offN = list.filter((x) => sg.off.has(key(x))).length;
    const val = sg.typed[c] !== undefined ? sg.typed[c] : avg ? String(round5(avg)) : st.budgets[c] !== undefined ? String(st.budgets[c]) : "";
    const open = sg.open.has(c);
    return `<div class="card" style="padding:10px 14px">
      <div class="row"><div class="grow"><div style="font-weight:600">${esc(c)}</div>
        <div class="sub" style="margin:0">average ${money(avg)}/month${st.budgets[c] !== undefined ? ` · now ${money(st.budgets[c])}` : ""}</div>
        ${list.length ? `<div class="sub" style="margin:0">${per.map((v, i) => `${mon(i)} ${money(v)}`).reverse().join(" · ")}</div>` : ""}</div>
        ${auto !== undefined ? `<div class="sub" style="max-width:120px;text-align:right">${money(auto)}<br>set by ✓ Monthly</div>`
          : `<input data-sbud="${esc(c)}" inputmode="decimal" value="${esc(val)}" style="width:100px;text-align:right">`}</div>
      ${list.length ? `<a href="#" class="hlink" data-sgopen="${esc(c)}" style="font-size:13px">${open ? "▾ Hide" : "▸ Show"} the ${list.length} charge${list.length > 1 ? "s" : ""}${offN ? ` (${offN} left out)` : ""}</a>` : ""}
      ${open ? `<div style="margin-top:6px">${list.slice().sort((a, b) => String(b.t.posted).localeCompare(String(a.t.posted))).map((x) => `
        <label class="row" style="padding:5px 0;border-top:1px solid rgba(255,255,255,.06);gap:8px;cursor:pointer;${sg.off.has(key(x)) ? "opacity:.55" : ""}">
          <input type="checkbox" data-sgx="${esc(key(x))}" data-sgc="${esc(c)}" ${sg.off.has(key(x)) ? "" : "checked"} style="width:auto;min-height:0;margin:0">
          <div class="grow"><div style="font-weight:600;font-size:14px">${esc(x.t.payee || x.t.description || "—")}</div>
            <div class="sub" style="margin:0">${fmtDate(localISO(new Date(x.t.posted)))}${x.oneTime ? ` · <span style="color:#F2C14E">one-time, left out to start</span>` : ""}
              · ${(chargeLookup.set(x.t.account_id + "|" + x.t.id, x.t), "")}<a href="#" class="hlink" data-cact="${esc(x.t.account_id + "|" + x.t.id)}" style="white-space:nowrap">⊕ Bill / budget</a></div></div>
          <div class="amt" style="font-size:14px">${money(-x.t.amount)}</div></label>`).join("")}</div>` : ""}
    </div>`;
  }).join("");
  $("tab-board").innerHTML = `<h2>Suggest my budgets</h2>
    <div class="sub">Each category = what you spent on average in ${av.months ? `the last ${av.months} full month${av.months > 1 ? "s" : ""}` : "(not enough bank history yet - at least one full month needed)"}, rounded up to $5. Tap <b>Show the charges</b> to check them: untick a charge to leave it out, tick it to count it - the suggestion updates. Big one-time charges ($500+ that don't repeat, like a car repair) start unticked. Change any number, empty = no budget. Only your own money counts.</div>
    ${rows || `<div class="card sub">No spending found yet.</div>`}
    <button class="btn" id="sbSave">Save these budgets</button><button class="btn ghost" id="sbBack">Back to Spending</button><div class="err" id="sbErr"></div>`;
  const tb = $("tab-board");
  $("sbBack").addEventListener("click", drawSpending);
  tb.querySelectorAll("[data-sbud]").forEach((inp) => inp.addEventListener("input", () => { sg.typed[inp.dataset.sbud] = inp.value; }));
  tb.querySelectorAll("[data-sgopen]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    const c = a.dataset.sgopen;
    if (sg.open.has(c)) sg.open.delete(c); else sg.open.add(c);
    const y = window.scrollY; drawSuggestBudgets(); window.scrollTo(0, y);
  }));
  tb.querySelectorAll("[data-sgx]").forEach((cb) => cb.addEventListener("change", () => {
    if (cb.checked) sg.off.delete(cb.dataset.sgx); else sg.off.add(cb.dataset.sgx);
    delete sg.typed[cb.dataset.sgc];   // the box follows the ticks again
    const y = window.scrollY; drawSuggestBudgets(); window.scrollTo(0, y);
  }));
  $("sbSave").addEventListener("click", async () => {
    $("sbSave").disabled = true;
    for (const inp of tb.querySelectorAll("[data-sbud]")) {
      const c = inp.dataset.sbud, v = inp.value.trim(), num = parseFloat(v.replace(/[$,]/g, ""));
      const { error } = v === "" || isNaN(num)
        ? await db.from("bank_budgets").delete().eq("member_id", me.id).eq("category", c)
        : await db.from("bank_budgets").upsert({ member_id: me.id, category: c, amount: Math.round(num * 100) / 100, updated_at: new Date().toISOString() }, { onConflict: "member_id,category" });
      if (error) { $("sbSave").disabled = false; return ($("sbErr").textContent = "Couldn't save " + c + ": " + error.message); }
      if (v === "" || isNaN(num)) delete st.budgets[c]; else st.budgets[c] = Math.round(num * 100) / 100;
    }
    drawSpending();
  });
}
function wantStores() {
  const av = monthlyAverages();
  return { months: av.months, list: av.stores.filter((x) => x.pn && storePriority(x.key, x.cat, spendState.ctx).pr === "want").map((x) => ({ ...x, avg: x.pAvg, n: x.pn })).sort((a, b) => b.avg - a.avg) };
}
function openCut() {
  const st = spendState, w = wantStores(), tot = w.list.reduce((s2, x) => s2 + x.avg, 0);
  $("tab-board").innerHTML = `<h2>What could I cut?</h2>
    <div class="card"><div class="sub">Wants, about</div><div class="big">${money(tot)} a month</div>
      <div class="sub">${w.months ? `Average of the last ${w.months} full month${w.months > 1 ? "s" : ""}` : "Not enough bank history yet"} · ${money(tot * 12)} a year</div></div>
    ${w.list.map((x) => `<div class="card row" style="padding:10px 14px"><div class="grow"><div style="font-weight:600">${esc(x.name)}</div>
      <div class="sub" style="margin:0">${esc(x.cat)} · ${x.n} charge${x.n > 1 ? "s" : ""}</div>
      <select data-cpr="${esc(x.key)}" data-ccat="${esc(x.cat)}" style="width:auto;padding:2px 6px;min-height:0;font-size:12px;margin-top:4px">${["must", "need", "want"].map((p) => `<option value="${p}" ${p === "want" ? "selected" : ""}>${PR_LABEL[p]}</option>`).join("")}</select></div>
      <div class="amt">${money(x.avg)}/mo</div></div>`).join("") || `<div class="card sub">Nothing marked Want. Open a category on Spending and mark stores Must have / Need / Want.</div>`}
    <div class="sub">Personal charges at stores marked Want (or guessed: eating out, shopping, entertainment, subscriptions...). Change one to Need or Must have and it leaves this list.</div>
    <button class="btn ghost" id="cutBack">Back to Spending</button><div class="err" id="spendErr"></div>`;
  window.scrollTo(0, 0);
  $("cutBack").addEventListener("click", drawSpending);
  $("tab-board").querySelectorAll("[data-cpr]").forEach((s2) => s2.addEventListener("change", async () => { s2.disabled = true; if (await saveStoreRule(s2.dataset.cpr, { priority: s2.value })) openCut(); }));
}
// P52: whose money - each person's own spending (me, my partner, the two of us, anyone whose accounts I can see, everyone)
function spendWhoOptions() {
  const st = spendState, ids = new Set();
  for (const a of Object.values(st.ctx.accts)) { if (a.owner_id) ids.add(a.owner_id); if (a.co_owner_id) ids.add(a.co_owner_id); }
  const opts = [["me", "Me"]];
  if (st.ctx.partner) opts.push(["pair", `Me & ${people[st.ctx.partner]?.display_name ?? "partner"}`]);
  for (const id of ids) if (id !== me.id && people[id]) opts.push([id, people[id].display_name]);
  opts.push(["all", "Everyone"]);
  return opts;
}
function spendWhoSet() {
  const st = spendState;
  return st.who === "all" ? null : st.who === "me" ? new Set([me.id]) : st.who === "pair" ? new Set([me.id, st.ctx.partner]) : new Set([st.who]);
}
function drawSpending() {
  const st = spendState, ctx = st.ctx;
  const whoSet = spendWhoSet();
  st.txs = st.allTxs.filter((t) => { if (!whoSet) return true; const a = ctx.accts[t.account_id] || {}; return whoSet.has(a.owner_id) || whoSet.has(a.co_owner_id); });
  const myBudgets = !whoSet || whoSet.has(me.id);   // budgets are each person's own - shown when my money is in the view
  const now = new Date();
  const mStart = new Date(now.getFullYear(), now.getMonth() - st.month, 1);
  const mEnd = new Date(now.getFullYear(), now.getMonth() - st.month + 1, 1);
  const label = mStart.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const inMonth = st.txs.filter((t) => { const d = new Date(t.posted); return d >= mStart && d < mEnd; });
  const by = {};
  for (const t of inMonth) {
    const c = spendCategory(t, ctx);
    (by[c] ??= { total: 0, list: [] });
    by[c].total += c === "Money in" ? Number(t.amount) : -Number(t.amount);
    by[c].list.push(t);
  }
  const budgetFor2 = (c) => myBudgets ? budgetFor(c) : null;
  const spentCats = SPEND_ORDER.filter((c) => by[c] || budgetFor2(c));
  const spent = SPEND_ORDER.reduce((tot, c) => tot + (by[c]?.total || 0), 0);
  const max = Math.max(1, ...spentCats.map((c) => by[c]?.total || 0));
  const sel = (attr, key, opts, extra = "") => `<select ${attr}="${esc(key)}" style="width:auto;display:inline-block;padding:2px 6px;min-height:0;font-size:12px;margin:3px 4px 0 0${extra}">${opts}</select>`;
  const useTag = (u) => u.kind === "business" ? `<span class="ptag" style="background:rgba(127,168,249,.18);color:#9DBBFF">${esc(bizName(u.business_id))}${u.tax_category ? " · " + esc(u.tax_category) : ""}</span>` : "";
  const txRow = (t, inStore) => {
    const key = merchantKey(t), u = chargeUse(t, ctx);
    const storeUse = (() => { const s = { ...ctx.tags }; delete s[t.account_id + "|" + t.id]; const u2 = chargeUse(t, { ...ctx, tags: s }); return u2.kind === "business" ? "Same as store: " + bizName(u2.business_id) : u2.kind === "personal" ? "Same as store: Personal" : "Same as store"; })();
    return `<div class="row" style="padding:6px 0;border-top:1px solid rgba(255,255,255,.06)">
      <div class="grow"><div style="font-weight:600">${esc(t.payee || t.description || "—")}${!inStore || u.src === "charge" ? useTag(u) : ""}</div>
      <div class="sub" style="margin:0">${t.posted ? fmtDate(localISO(new Date(t.posted))) : ""}${t.pending ? " · pending" : ""}
        ${inStore ? "" : " · " + sel("data-recat", key, SPEND_ALL.map((c) => `<option ${c === spendCategory(t, ctx) ? "selected" : ""}>${c}</option>`).join(""))}
        ${inStore || Number(t.amount) > 0 ? sel("data-tuse", t.account_id + "|" + t.id, useOptions(u.src === "charge" ? useVal(u) : "", storeUse, true)) : ""}
        ${(() => { const rc = (ctx.tags[t.account_id + "|" + t.id]?.receipt_paths || []).length; return Number(t.amount) < 0 ? `<a href="#" class="hlink" data-rcpt="${esc(t.account_id + "|" + t.id)}" style="white-space:nowrap">📎 ${rc ? rc + " receipt" + (rc > 1 ? "s" : "") : "Add receipt"}</a>` : ""; })()}
        ${Number(t.amount) < 0 ? (chargeLookup.set(t.account_id + "|" + t.id, t), `<a href="#" class="hlink" data-cact="${esc(t.account_id + "|" + t.id)}" style="white-space:nowrap">⊕ Bill / budget</a>`) : ""}</div></div>
      <div class="amt" style="${Number(t.amount) > 0 ? "color:var(--paid)" : ""}">${Number(t.amount) > 0 ? "+" : "-"}${money(Math.abs(t.amount))}</div></div>`;
  };
  // inside an open category: one block per store with its remembered settings
  const storeBlock = (key, list, cat) => {
    const r = ctx.rules[key] || {};
    const tot = list.reduce((s, t) => s - Number(t.amount), 0);
    const pr = storePriority(key, cat, ctx);
    const u = r.kind && !(r.kind === "business" && !r.business_id) ? { kind: r.kind, business_id: r.business_id, tax_category: r.tax_category } : { kind: null };
    const b = u.kind === "business" ? st.biz.find((x) => x.id === u.business_id) : null;
    const taxOpts = b ? `<option value="" ${!u.tax_category ? "selected" : ""}>Tax category?</option>` +
      [...new Set([...(b.tax_cats || []), ...(u.tax_category ? [u.tax_category] : [])])].map((c) => `<option ${c === u.tax_category ? "selected" : ""}>${esc(c)}</option>`).join("") +
      (b.owner_id === me.id ? `<option value="__add">+ Add or rename…</option>` : "") : "";
    const open = st.store === key;
    return `<div style="padding:8px 0;border-top:1px solid rgba(255,255,255,.08)">
      <div class="row" data-store="${esc(key)}" style="cursor:pointer"><div class="grow" style="font-weight:600">${esc(list[0].payee || list[0].description || key)} <span class="sub">${list.length} charge${list.length > 1 ? "s" : ""} ${open ? "▾" : "▸"}</span>${useTag(u)}</div><b>${money(tot)}</b></div>
      <div>${sel("data-scat", key, SPEND_ALL.map((c) => `<option ${c === cat ? "selected" : ""}>${c}</option>`).join(""))}${sel("data-spr", key,
        `<option value="" ${!pr.pr ? "selected" : ""}>Must/Need/Want?</option>` + ["must", "need", "want"].map((p) => `<option value="${p}" ${pr.pr === p ? "selected" : ""}>${PR_LABEL[p]}${pr.guess && pr.pr === p ? " (guess)" : ""}</option>`).join(""))}${sel("data-suse", key, useOptions(useVal(u)))}${b ? sel("data-stax", key, taxOpts) : ""}${cat === "Bills" || cat === "Subscriptions" ? `<label style="font-size:12px;white-space:nowrap;margin-left:4px"><input type="checkbox" data-smon="${esc(key)}" ${r.monthly ? "checked" : ""} style="width:auto;min-height:0;vertical-align:-2px"> Monthly</label>` : ""}</div>
      ${open ? `<div style="margin-top:4px">${list.map((t) => txRow(t, true)).join("")}</div>` : ""}</div>`;
  };
  const storesOf = (list, cat) => {
    const g = new Map();
    for (const t of list) { const k = merchantKey(t); if (!g.has(k)) g.set(k, []); g.get(k).push(t); }
    return [...g.entries()].sort((a, b) => b[1].reduce((s, t) => s - t.amount, 0) - a[1].reduce((s, t) => s - t.amount, 0)).map(([k, l]) => storeBlock(k, l, cat)).join("");
  };
  let h = `<h2 class="row" style="justify-content:space-between">Spending <span>
      <a href="#" data-mon="1" class="hlink" style="margin-right:14px;${st.month === 1 ? "font-weight:700" : ""}">Last month</a>
      <a href="#" data-mon="0" class="hlink" style="${st.month === 0 ? "font-weight:700" : ""}">This month</a></span></h2>
    <div class="tiles"><div class="tile"><div class="sub">${esc(label)} spent</div><div class="tnum">${money(spent)}</div></div>
      <div class="tile"><div class="sub">Money in</div><div class="tnum" style="color:var(--paid)">${money(by["Money in"]?.total || 0)}</div></div></div>
    <div style="margin:10px 0 0;display:flex;flex-wrap:wrap;gap:6px">${spendWhoOptions().map(([v, n]) => `<a href="#" class="chip" data-who="${esc(v)}" style="text-decoration:none;${st.who === v ? "background:var(--accent);color:#000;font-weight:700" : ""}">${esc(n)}</a>`).join("")}</div>
    ${st.allTxs.length && !st.txs.length ? `<div class="sub">No bank accounts for this person that you can see.</div>` : ""}
    ${!myBudgets ? `<div class="sub" style="margin:6px 0 0">Budgets are each person's own, so they show only on your own money.</div>` : ""}
    ${(() => { const w = wantStores(); const t = w.list.reduce((a, x) => a + x.avg, 0); return w.months && t > 0 ? `<a href="#" id="spCut" class="card row" style="display:flex;padding:10px 14px;margin-top:10px;text-decoration:none;color:inherit"><div class="grow"><b>What could I cut?</b><div class="sub" style="margin:0">Wants: about ${money(t)} a month</div></div><span class="hlink">›</span></a>` : ""; })()}
    <div class="sub" style="margin:8px 0 0">${myBudgets ? `<a href="#" id="spSug" class="hlink">Suggest my budgets</a> · ` : ""}${bizTools ? `<a href="#" id="spBiz" class="hlink">My businesses</a> · ` : ""}<a href="#" id="spRc" class="hlink">Receipts</a>${bizTools ? ` · <a href="#" id="spTax" class="hlink">Tax report ›</a>` : ""}</div>
    <input id="spendQ" placeholder="Search: Meijer, gas, Amazon…" value="${esc(st.q)}" autocomplete="off" style="margin:10px 0">
    <div id="spendSearch"></div><div id="spendCats">`;
  h += spentCats.map((c) => {
    const tot = by[c]?.total || 0, bb = budgetFor2(c), bud = bb?.amt;
    const over = bud !== undefined && tot > bud;
    return `<div class="card" style="padding:12px 14px;cursor:pointer" data-cat="${esc(c)}">
      <div class="row"><div class="grow" style="font-weight:600">${esc(c)}</div><b style="${over ? "color:var(--red)" : ""}">${money(tot)}</b></div>
      <div style="height:6px;border-radius:3px;background:rgba(255,255,255,.08);margin-top:6px"><div style="height:6px;border-radius:3px;width:${Math.min(100, Math.round((bud ? tot / Math.max(bud, 1) : tot / max) * 100))}%;background:${over ? "var(--red)" : "var(--accent)"}"></div></div>
      <div class="sub" style="margin:4px 0 0">${by[c]?.list.length || 0} charges${bud !== undefined ? ` · budget ${money(bud)}${bb.auto ? " (✓ Monthly stores)" : ""}${over ? ` · over by ${money(tot - bud)}` : ` · ${money(bud - tot)} left`}` : ""}
        ${bb?.auto || !myBudgets ? "" : `· <a href="#" data-bud="${esc(c)}" class="hlink">${bud !== undefined ? "change budget" : "set a budget"}</a>`}</div>
      ${st.open === c ? `<div style="margin-top:8px;cursor:default" data-inner="1">${by[c]?.list.length ? storesOf(by[c].list, c) : `<div class="sub">Nothing yet this month.</div>`}</div>` : ""}</div>`;
  }).join("");
  const other = ["Transfers & Cash App", "Money in", "Not spending"].filter((c) => by[c]);
  if (other.length) h += `<div class="sub" style="margin-top:12px">Not counted as spending: ` + other.map((c) => `<a href="#" data-cat="${esc(c)}" class="hlink">${esc(c)} ${money(by[c].total)}</a>`).join(" · ") + `</div>` +
    (other.includes(st.open) ? `<div class="card">${by[st.open].list.map((t) => txRow(t, false)).join("")}</div>` : "");
  h += `</div><div class="sub" style="margin-top:12px">Sorted by store name. Open a category to set each store's category, Must have / Need / Want and Personal or Business - it remembers. Tap a store to see its charges; one charge can be marked differently.</div>
    <button class="btn ghost" data-back="1">Back</button><div class="err" id="spendErr"></div>`;
  $("tab-board").innerHTML = h;
  const tb = $("tab-board");
  tb.querySelector("[data-back]").addEventListener("click", loadBoard);
  $("spBiz")?.addEventListener("click", (e) => { e.preventDefault(); openBusinesses(); });
  $("spTax")?.addEventListener("click", (e) => { e.preventDefault(); openTaxReport(); });
  $("spRc").addEventListener("click", (e) => { e.preventDefault(); openReceiptInbox(); });
  $("spSug")?.addEventListener("click", (e) => { e.preventDefault(); openSuggestBudgets(); });
  $("spCut")?.addEventListener("click", (e) => { e.preventDefault(); openCut(); });
  tb.querySelectorAll("[data-who]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); st.who = a.dataset.who; st.open = null; st.store = null; drawSpending(); }));
  tb.querySelectorAll("[data-mon]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); st.month = Number(a.dataset.mon); st.open = null; drawSpending(); }));
  tb.querySelectorAll("[data-cat]").forEach((el) => el.addEventListener("click", (e) => {
    if (e.target.closest("select,label,[data-bud],[data-inner],a.hlink:not([data-cat])")) return;
    e.preventDefault();
    st.open = st.open === el.dataset.cat ? null : el.dataset.cat; st.store = null;
    drawSpending();
  }));
  tb.querySelectorAll("[data-store]").forEach((el) => el.addEventListener("click", () => { st.store = st.store === el.dataset.store ? null : el.dataset.store; drawSpending(); }));
  tb.querySelectorAll("[data-bud]").forEach((a) => a.addEventListener("click", async (e) => {
    e.preventDefault(); e.stopPropagation();
    const cur = st.budgets[a.dataset.bud];
    const v = prompt(`Monthly budget for ${a.dataset.bud} (leave empty to remove):`, cur !== undefined ? String(cur) : "");
    if (v === null) return;
    const n = parseFloat(String(v).replace(/[$,]/g, ""));
    const { error } = v.trim() === "" || isNaN(n)
      ? await db.from("bank_budgets").delete().eq("member_id", me.id).eq("category", a.dataset.bud)
      : await db.from("bank_budgets").upsert({ member_id: me.id, category: a.dataset.bud, amount: Math.round(n * 100) / 100 }, { onConflict: "member_id,category" });
    if (error) return ($("spendErr").textContent = "Couldn't save: " + error.message);
    if (v.trim() === "" || isNaN(n)) delete st.budgets[a.dataset.bud]; else st.budgets[a.dataset.bud] = Math.round(n * 100) / 100;
    drawSpending();
  }));
  const onSel = (attr, fn) => tb.querySelectorAll(`[${attr}]`).forEach((s) => {
    s.addEventListener("click", (e) => e.stopPropagation());
    s.addEventListener("change", async (e) => { e.stopPropagation(); s.disabled = true; await fn(s, s.getAttribute(attr)); drawSpending(); });
  });
  onSel("data-recat", (s, key) => saveStoreRule(key, { category: s.value }));
  onSel("data-scat", (s, key) => saveStoreRule(key, { category: s.value }));
  onSel("data-spr", (s, key) => saveStoreRule(key, { priority: s.value || null }));
  onSel("data-smon", (s, key) => saveStoreRule(key, { monthly: s.checked }));
  onSel("data-suse", async (s, key) => { const f = await pickUse(s.value, st.open); if (f) await saveStoreRule(key, f); });
  onSel("data-stax", async (s, key) => {
    const r = ctx.rules[key];
    if (s.value === "__add") { await editTaxCats(r.business_id); return; }
    await saveStoreRule(key, { tax_category: s.value || null });
  });
  onSel("data-tuse", async (s, id) => {
    const [account_id, tx_id] = id.split("|");
    const t = st.txs.find((x) => x.account_id === account_id && x.id === tx_id);
    const f = await pickUse(s.value, spendCategory(t, ctx));
    if (!f) return;
    if (!f.kind) {
      const keep = ctx.tags[id] && ((ctx.tags[id].receipt_paths || []).length || ctx.tags[id].note);   // P54: receipts stay on the charge
      const { error } = keep
        ? await db.from("bank_tx_tags").update({ set_by: me.id, kind: null, business_id: null, tax_category: null, updated_at: new Date().toISOString() }).eq("account_id", account_id).eq("tx_id", tx_id)
        : await db.from("bank_tx_tags").delete().eq("account_id", account_id).eq("tx_id", tx_id);
      if (error) return ($("spendErr").textContent = "Couldn't save: " + error.message);
      if (keep) Object.assign(ctx.tags[id], { kind: null, business_id: null, tax_category: null }); else delete ctx.tags[id];
      return;
    }
    const row = { account_id, tx_id, set_by: me.id, ...f, posted: t.posted, amount: t.amount, payee: t.payee || t.description, updated_at: new Date().toISOString() };
    const { error } = await db.from("bank_tx_tags").upsert(row, { onConflict: "account_id,tx_id" });
    if (error) return ($("spendErr").textContent = "Couldn't save: " + error.message);
    ctx.tags[id] = { ...(ctx.tags[id] || {}), ...row };
  });
  tb.querySelectorAll("[data-rcpt]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault(); e.stopPropagation();
    const [account_id, tx_id] = a.dataset.rcpt.split("|");
    openReceipts(st.txs.find((x) => x.account_id === account_id && x.id === tx_id), drawSpending);
  }));
  const runSearch = () => {
    const q = $("spendQ").value.trim().toLowerCase();
    st.q = $("spendQ").value;
    if (q.length < 2) return ($("spendSearch").innerHTML = "");
    const hits = st.txs.filter((t) => (String(t.payee || "") + " " + String(t.description || "") + " " + spendCategory(t, ctx)).toLowerCase().includes(q));
    const monthHits = hits.filter((t) => { const d = new Date(t.posted); return d >= mStart && d < mEnd; });
    const sum = (l) => l.reduce((tot, t) => tot - Number(t.amount), 0);
    $("spendSearch").innerHTML = `<div class="card"><div style="font-weight:600">"${esc($("spendQ").value)}": ${money(sum(monthHits))} in ${esc(label)} · ${money(sum(hits))} in the last 3 months (${hits.length})</div>
      ${hits.slice(0, 40).map((t) => txRow(t, false)).join("")}</div>`;
    $("spendSearch").querySelectorAll("[data-recat]").forEach((s) => s.addEventListener("change", async () => { s.disabled = true; await saveStoreRule(s.dataset.recat, { category: s.value }); drawSpending(); }));
  };
  $("spendQ").addEventListener("input", runSearch);
  if (st.q) runSearch();
}
// P54: receipt photos for one charge (private bucket "receipts", folder of the business owner - or mine)
async function openReceipts(t, back) {
  const ctx = spendState.ctx, id = t.account_id + "|" + t.id;
  const tag = ctx.tags[id] || null, u = chargeUse(t, ctx);
  const paths = tag?.receipt_paths || [];
  $("tab-board").innerHTML = `<h2>Receipts</h2>
    <div class="card"><div class="name">${esc(t.payee || t.description || "—")}</div>
      <div class="sub" style="margin:0">${t.posted ? fmtDate(localISO(new Date(t.posted))) : ""} · ${money(Math.abs(t.amount))}${u.kind === "business" ? " · " + esc(bizName(u.business_id)) + (u.tax_category ? " · " + esc(u.tax_category) : "") : u.kind === "personal" ? " · Personal" : ""}</div></div>
    <div id="rcList" class="sub">${paths.length ? "Loading…" : "No receipt yet."}</div>
    <label class="btn" style="display:block;text-align:center">📷 Add a receipt photo or PDF<input type="file" id="rcFile" accept="image/*,application/pdf" style="display:none"></label>
    <label class="sub" for="rcNote" style="display:block;margin-top:12px">Note for your accountant (optional)</label>
    <input id="rcNote" maxlength="300" value="${esc(tag?.note || "")}" placeholder="e.g. printer ink for inspection reports">
    <button class="btn ghost" id="rcBack">Back</button><div class="err" id="rcErr"></div>`;
  window.scrollTo(0, 0);
  $("rcBack").addEventListener("click", back);
  const saveTag = async (fields) => {
    const row = ctx.tags[id]
      ? await db.from("bank_tx_tags").update({ set_by: me.id, ...fields, updated_at: new Date().toISOString() }).eq("account_id", t.account_id).eq("tx_id", t.id)
      : await db.from("bank_tx_tags").insert({ account_id: t.account_id, tx_id: t.id, set_by: me.id, kind: null, posted: t.posted, amount: t.amount, payee: t.payee || t.description, ...fields });
    if (row.error) { $("rcErr").textContent = "Couldn't save: " + row.error.message; return false; }
    ctx.tags[id] = { ...(ctx.tags[id] || { account_id: t.account_id, tx_id: t.id, kind: null, receipt_paths: [] }), ...fields };
    return true;
  };
  $("rcNote").addEventListener("change", () => saveTag({ note: $("rcNote").value.trim() || null }));
  $("rcFile").addEventListener("change", async () => {
    const f = $("rcFile").files[0];
    if (!f) return;
    $("rcErr").textContent = "Uploading…";
    try {
      const isPdf = f.type === "application/pdf";
      if (isPdf && f.size > 10 * 1048576) throw new Error("PDF is over 10 MB");
      const body = isPdf ? f : await scaledJpeg(f, 2000);
      let owner = u.kind === "business" ? (spendState.biz.find((b) => b.id === u.business_id)?.owner_id || me.id) : me.id;
      if (!sameMoneyId(owner)) owner = me.id;   // P94: a family business - my folder, the owner can still see it
      const path = `${owner}/${(t.account_id + "_" + t.id).replace(/[^A-Za-z0-9_-]/g, "")}_${Date.now()}.${isPdf ? "pdf" : "jpg"}`;
      const { error } = await db.storage.from("receipts").upload(path, body, { contentType: isPdf ? "application/pdf" : "image/jpeg" });
      if (error) throw error;
      if (await saveTag({ receipt_paths: [...(ctx.tags[id]?.receipt_paths || []), path] })) openReceipts(t, back);
    } catch (err) { $("rcErr").textContent = "Couldn't add it: " + (err.message || err); }
  });
  if (!paths.length) return;
  const { data } = await db.storage.from("receipts").createSignedUrls(paths, 3600);
  $("rcList").innerHTML = (data || []).map((d, i) => `<div class="card" style="padding:8px">
      ${/\.pdf$/i.test(paths[i]) ? `<a class="hlink" href="${esc(d.signedUrl || "#")}" target="_blank" rel="noopener">📄 Open PDF receipt</a>` : `<a href="${esc(d.signedUrl || "#")}" target="_blank" rel="noopener"><img src="${esc(d.signedUrl || "")}" alt="receipt" style="width:100%;border-radius:8px"></a>`}
      <div style="text-align:right"><a href="#" class="hlink" data-rcdel="${i}" style="color:var(--red)">Remove</a></div></div>`).join("");
  $("rcList").querySelectorAll("[data-rcdel]").forEach((a) => a.addEventListener("click", async (e) => {
    e.preventDefault();
    if (!confirm("Remove this receipt? The photo is deleted.")) return;
    const p = paths[Number(a.dataset.rcdel)];
    const { error } = await db.storage.from("receipts").remove([p]);
    if (error) return ($("rcErr").textContent = "Couldn't remove: " + error.message);
    if (await saveTag({ receipt_paths: paths.filter((x) => x !== p) })) openReceipts(t, back);
  }));
}
// P55: tax report per business - totals by tax category for a date range, the charges behind each, CSV for the accountant
let taxState = { biz: null, from: null, to: null, open: null };
async function loadAllTx(from, to) {   // the server hands out 1000 rows at a time
  const out = [];
  for (let i = 0; i < 20000; i += 1000) {
    const { data, error } = await db.from("bank_transactions").select("account_id,id,posted,amount,description,payee,pending")
      .gte("posted", from).lt("posted", to).order("posted", { ascending: false }).range(i, i + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}
async function openTaxReport(opts = {}) {
  const st = spendState, y = new Date().getFullYear();
  const own = ownBiz();
  if (!own.length) { alert("Add a business first (My businesses), then mark its stores or charges Business."); return openBusinesses(); }
  taxState = { ...taxState, ...opts };
  if (!taxState.biz || !own.some((b) => b.id === taxState.biz)) taxState.biz = (own.find((b) => b.owner_id === me.id) || own[0]).id;
  if (!taxState.from) { taxState.from = `${y}-01-01`; taxState.to = `${y}-12-31`; }
  $("tab-board").innerHTML = `<h2>Tax report</h2><div class="sub">Loading…</div>`;
  window.scrollTo(0, 0);
  let txs;
  try {
    const end = new Date(taxState.to + "T00:00:00"); end.setDate(end.getDate() + 1);
    txs = await loadAllTx(new Date(taxState.from + "T00:00:00").toISOString(), end.toISOString());
  } catch (err) {
    $("tab-board").innerHTML = `<h2>Tax report</h2><div class="err">Couldn't load: ${esc(err.message)}</div><button class="btn ghost" id="trBack">Back</button>`;
    return $("trBack").addEventListener("click", drawSpending);
  }
  const { data: tags } = await db.from("bank_tx_tags").select("account_id,tx_id,kind,business_id,tax_category,note,set_by,receipt_paths,posted,amount,payee");
  st.ctx.tags = Object.fromEntries((tags || []).map((g) => [g.account_id + "|" + g.tx_id, g]));
  taxState.txs = txs;
  drawTaxReport();
}
function taxRows() {
  const st = spendState, ctx = st.ctx, ts = taxState, rows = [], seen = new Set();
  const inRange = (d) => { const x = localISO(new Date(d)); return x >= ts.from && x <= ts.to; };
  for (const t of ts.txs) {
    seen.add(t.account_id + "|" + t.id);
    const u = chargeUse(t, ctx);
    if (u.kind !== "business" || u.business_id !== ts.biz) continue;
    rows.push({ t, cat: u.tax_category || "", src: u.src });
  }
  // marks on charges this phone can't load (another person's account, cash expenses, cleaned-up bank rows) - from the saved copy
  for (const g of Object.values(ctx.tags)) {
    const k = g.account_id + "|" + g.tx_id;
    if (seen.has(k) || g.kind !== "business" || g.business_id !== ts.biz || !g.posted || !inRange(g.posted)) continue;
    rows.push({ t: { account_id: g.account_id, id: g.tx_id, posted: g.posted, amount: g.amount, payee: g.payee, description: g.payee }, cat: g.tax_category || "", src: "charge" });
  }
  rows.sort((a, b) => String(b.t.posted).localeCompare(String(a.t.posted)));
  return rows;
}
function acctName(id) {
  if (id === "cash") return "Cash / other";
  const a = spendState.ctx.accts[id];
  return a ? [a.org_name, a.name].filter(Boolean).join(" ") : "Other account";
}
function drawTaxReport() {
  const st = spendState, ts = taxState, ctx = st.ctx, y = new Date().getFullYear();
  const b = st.biz.find((x) => x.id === ts.biz);
  const rows = taxRows();
  const exp = rows.filter((r) => Number(r.t.amount) < 0), inc = rows.filter((r) => Number(r.t.amount) > 0);
  const totExp = exp.reduce((s2, r) => s2 - Number(r.t.amount), 0), totInc = inc.reduce((s2, r) => s2 + Number(r.t.amount), 0);
  const cats = {};
  for (const r of exp) { const c = r.cat || "Not sorted yet"; (cats[c] ??= { total: 0, list: [] }); cats[c].total -= Number(r.t.amount); cats[c].list.push(r); }
  const order = [...(b.tax_cats || []), ...Object.keys(cats).filter((c) => !(b.tax_cats || []).includes(c))].filter((c) => cats[c]);
  const recCount = (r) => (ctx.tags[r.t.account_id + "|" + r.t.id]?.receipt_paths || []).length;
  const line = (r) => {
    const id = r.t.account_id + "|" + r.t.id, rc = recCount(r), note = ctx.tags[id]?.note;
    const adder = ctx.tags[id]?.set_by, by = adder && !sameMoneyId(adder) ? ` · <b>added by ${esc(people[adder]?.display_name ?? "family")}</b>` : "";
    return `<div class="row" style="padding:6px 0;border-top:1px solid rgba(255,255,255,.06)"><div class="grow">
      <div style="font-weight:600">${esc(r.t.payee || r.t.description || "—")}</div>
      <div class="sub" style="margin:0">${fmtDate(localISO(new Date(r.t.posted)))} · ${esc(acctName(r.t.account_id))}${note ? " · " + esc(note) : ""}${by}
        · <a href="#" class="hlink" data-trr="${esc(id)}">📎 ${rc ? rc + " receipt" + (rc > 1 ? "s" : "") : "add receipt"}</a></div></div>
      <div class="amt">${money(Math.abs(r.t.amount))}</div></div>`;
  };
  const oldest = ts.txs.reduce((m, t) => (t.posted && t.posted < m ? t.posted : m), new Date().toISOString());
  const presets = [["This year", `${y}-01-01`, `${y}-12-31`], ["Last year", `${y - 1}-01-01`, `${y - 1}-12-31`]];
  const on = "background:var(--accent);color:#000;font-weight:700";
  $("tab-board").innerHTML = `<h2>Tax report</h2>
    <div class="card" style="border:1px solid rgba(242,193,78,.4)"><div class="sub" style="margin:0">This page only organizes your numbers by the categories you picked. <b>Your accountant decides what is deductible</b> and how much.</div></div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0">${ownBiz().map((x) => `<a href="#" class="chip" data-trb="${x.id}" style="text-decoration:none;${x.id === ts.biz ? on : ""}">${esc(bizName(x.id))}</a>`).join("")}</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">${presets.map(([n, f, t]) => `<a href="#" class="chip" data-trp="${f}|${t}" style="text-decoration:none;${ts.from === f && ts.to === t ? on : ""}">${n}</a>`).join("")}
      <input type="date" id="trFrom" value="${ts.from}" style="width:auto;padding:4px;min-height:0"> to <input type="date" id="trTo" value="${ts.to}" style="width:auto;padding:4px;min-height:0"></div>
    <div class="tiles" style="margin-top:10px"><div class="tile"><div class="sub">Business costs</div><div class="tnum">${money(totExp)}</div></div>
      <div class="tile"><div class="sub">Business money in</div><div class="tnum" style="color:var(--paid)">${money(totInc)}</div></div></div>
    <div class="sub">${exp.length} charge${exp.length === 1 ? "" : "s"} · ${exp.filter((r) => recCount(r)).length} with receipts${ts.txs.length ? ` · bank history in these dates starts ${esc(fmtDate(localISO(new Date(oldest))))}` : ""}</div>
    ${order.map((c) => `<div class="card" style="padding:12px 14px;cursor:pointer" data-trc="${esc(c)}">
      <div class="row"><div class="grow" style="font-weight:600;${c === "Not sorted yet" ? "color:var(--red)" : ""}">${esc(c)}</div><b>${money(cats[c].total)}</b></div>
      <div class="sub" style="margin:2px 0 0">${cats[c].list.length} charge${cats[c].list.length > 1 ? "s" : ""}${c === "Not sorted yet" ? " · pick a tax category on Spending (open the store)" : ""}</div>
      ${ts.open === c ? `<div data-inner="1" style="cursor:default">${cats[c].list.map(line).join("")}</div>` : ""}</div>`).join("") || `<div class="card sub">Nothing marked for ${esc(b.name)} in these dates. On Spending, open a category and set a store (or one charge) to "Business: ${esc(b.name)}".</div>`}
    ${inc.length ? `<div class="card" style="padding:12px 14px;cursor:pointer" data-trc="__income"><div class="row"><div class="grow" style="font-weight:600">Money in (income)</div><b style="color:var(--paid)">${money(totInc)}</b></div>
      ${ts.open === "__income" ? `<div data-inner="1" style="cursor:default">${inc.map(line).join("")}</div>` : ""}</div>` : ""}
    <button class="btn" id="trCsv">⬇ Download for my accountant (spreadsheet)</button>
    <button class="btn ghost" id="trCash">+ Add a cash expense (no bank charge)</button>
    <button class="btn ghost" id="trBack">Back to Spending</button><div class="err" id="trErr"></div>`;
  const tb = $("tab-board");
  $("trBack").addEventListener("click", drawSpending);
  tb.querySelectorAll("[data-trb]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); ts.biz = a.dataset.trb; ts.open = null; drawTaxReport(); }));
  tb.querySelectorAll("[data-trp]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); const [f, t] = a.dataset.trp.split("|"); openTaxReport({ from: f, to: t, open: null }); }));
  const dates = () => { const f = $("trFrom").value, t = $("trTo").value; if (f && t && f <= t) openTaxReport({ from: f, to: t, open: null }); };
  $("trFrom").addEventListener("change", dates); $("trTo").addEventListener("change", dates);
  tb.querySelectorAll("[data-trc]").forEach((el) => el.addEventListener("click", (e) => {
    if (e.target.closest("[data-inner]")) return;
    ts.open = ts.open === el.dataset.trc ? null : el.dataset.trc; drawTaxReport();
  }));
  tb.querySelectorAll("[data-trr]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault(); e.stopPropagation();
    const r = rows.find((x) => x.t.account_id + "|" + x.t.id === a.dataset.trr);
    openReceipts(r.t, drawTaxReport);
  }));
  $("trCsv").addEventListener("click", () => {
    const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["Date", "Payee / store", "Type", "Amount", "Tax category", "Business", "Account", "Note", "Receipts"].map(q).join(",")];
    for (const r of rows) {
      const g = ctx.tags[r.t.account_id + "|" + r.t.id];
      lines.push([localISO(new Date(r.t.posted)), r.t.payee || r.t.description, Number(r.t.amount) < 0 ? "Expense" : "Income",
        Math.abs(Number(r.t.amount)).toFixed(2), Number(r.t.amount) > 0 ? r.cat || "Income" : r.cat || "Not sorted yet", b.name, acctName(r.t.account_id), g?.note || "", (g?.receipt_paths || []).length].map(q).join(","));
    }
    lines.push("", [q("Totals by tax category"), q(`${ts.from} to ${ts.to}`)].join(","));
    for (const c of order) lines.push([q(c), cats[c].total.toFixed(2)].join(","));
    lines.push([q("Total business costs"), totExp.toFixed(2)].join(","), [q("Total money in"), totInc.toFixed(2)].join(","));
    lines.push("", q("Organized by the Family Billboard app from bank data and the owner's own categories. The accountant decides what is deductible."));
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `${b.name.replace(/[^A-Za-z0-9 _-]/g, "")} ${ts.from} to ${ts.to}.csv` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  $("trCash").addEventListener("click", async () => {
    const payee = prompt("Paid to (store or person):"); if (!payee || !payee.trim()) return;
    const amt = parseFloat(String(prompt("Amount ($):") || "").replace(/[$,]/g, "")); if (!(amt > 0)) return;
    const day = prompt("Date (YYYY-MM-DD):", localISO(new Date())); if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return alert("Date must look like 2026-11-28.");
    const cat = prompt(`Tax category for ${b.name}:\n${(b.tax_cats || []).join(", ")}`, "Supplies");
    const row = { account_id: "cash", tx_id: crypto.randomUUID(), set_by: me.id, kind: "business", business_id: b.id, tax_category: cat && cat.trim() ? cat.trim() : null,
      posted: new Date(day + "T12:00:00").toISOString(), amount: -Math.round(amt * 100) / 100, payee: payee.trim().slice(0, 120) };
    const { error } = await db.from("bank_tx_tags").insert(row);
    if (error) return ($("trErr").textContent = "Couldn't add: " + error.message);
    ctx.tags["cash|" + row.tx_id] = { ...row, receipt_paths: [] };
    drawTaxReport();
  });
}
// P52: my businesses (each person has their own) and their tax categories
async function editTaxCats(bizId) {
  const b = spendState.biz.find((x) => x.id === bizId);
  if (!b || b.owner_id !== me.id) return alert("Only the business owner can change its tax categories.");
  const v = prompt(`Tax categories for ${b.name}.\nType a NEW name to add one, or "old name = new name" to rename one:\n\n${(b.tax_cats || []).join(", ")}`);
  if (!v || !v.trim()) return;
  if (v.includes("=")) {
    const [oldN, newN] = v.split("=").map((x) => x.trim());
    if (!b.tax_cats.includes(oldN)) return alert(`"${oldN}" isn't in the list (spelling must match).`);
    const { error } = await db.rpc("rename_tax_category", { p_business: b.id, p_old: oldN, p_new: newN });
    if (error) return alert("Couldn't rename: " + error.message);
    b.tax_cats = b.tax_cats.map((c) => (c === oldN ? newN : c));
    for (const r of Object.values(spendState.ctx?.rules || {})) if (r.business_id === b.id && r.tax_category === oldN) r.tax_category = newN;
    for (const g of Object.values(spendState.ctx?.tags || {})) if (g.business_id === b.id && g.tax_category === oldN) g.tax_category = newN;
  } else {
    const cats = [...new Set([...(b.tax_cats || []), v.trim().slice(0, 40)])];
    const { error } = await db.from("businesses").update({ tax_cats: cats }).eq("id", b.id);
    if (error) return alert("Couldn't add: " + error.message);
    b.tax_cats = cats;
  }
}
function openBusinesses() {
  const st = spendState;
  const mine = st.biz.filter((b) => b.owner_id === me.id), theirs = st.biz.filter((b) => b.owner_id !== me.id && sameMoneyId(b.owner_id));
  $("tab-board").innerHTML = `<h2>My businesses</h2>
    <div class="sub">Each person keeps their own business(es). Mark a store or a single charge with the business it belongs to; each business gets its own tax totals, so nothing is lumped together.${st.ctx.partner ? ` You and ${esc(people[st.ctx.partner]?.display_name ?? "your partner")} can each pick the other's business for a charge (handy on joint accounts).` : ""}</div>
    ${mine.map((b) => `<div class="card"><div class="row"><div class="grow name">${esc(b.name)}</div><a href="#" class="hlink" data-bren="${b.id}">Rename</a></div>
      <div class="sub" style="margin:6px 0 0">Tax categories: ${(b.tax_cats || []).map(esc).join(", ")}</div>
      <a href="#" class="hlink" data-btax="${b.id}">Add or rename a tax category</a> · <a href="#" class="hlink" data-bdel="${b.id}" style="color:var(--red)">Remove business</a>
      ${"family_receipts" in b ? `<div class="check" style="margin-top:10px"><input type="checkbox" data-bfam="${b.id}" ${b.family_receipts ? "checked" : ""}><label style="margin:0;color:var(--text)">Let the family file receipts here - they only see the name, and their receipts show up in your Receipts and Tax report</label></div>` : ""}</div>`).join("") || `<div class="card sub">No business yet.</div>`}
    <button class="btn" id="bizAdd">+ Add a business</button>
    ${theirs.length ? `<h3 style="margin-top:18px">${esc(people[st.ctx.partner]?.display_name ?? "Partner")}'s</h3>` + theirs.map((b) => `<div class="card"><div class="name">${esc(b.name)}</div></div>`).join("") : ""}
    ${st.biz.length ? `<button class="btn" id="bizTax">Tax report ›</button>` : ""}
    <button class="btn ghost" id="bizBack">Back to Spending</button>`;
  window.scrollTo(0, 0);
  const tb = $("tab-board");
  $("bizBack").addEventListener("click", drawSpending);
  $("bizTax")?.addEventListener("click", () => openTaxReport());
  $("bizAdd").addEventListener("click", async () => { if (await addBusiness()) openBusinesses(); });
  tb.querySelectorAll("[data-bfam]").forEach((x) => x.addEventListener("change", async () => {
    const b = st.biz.find((y) => y.id === x.dataset.bfam);
    x.disabled = true;
    const { error } = await db.from("businesses").update({ family_receipts: x.checked }).eq("id", b.id);
    x.disabled = false;
    if (error) { x.checked = !x.checked; return alert("Couldn't save: " + error.message); }
    b.family_receipts = x.checked;
  }));
  tb.querySelectorAll("[data-btax]").forEach((a) => a.addEventListener("click", async (e) => { e.preventDefault(); await editTaxCats(a.dataset.btax); openBusinesses(); }));
  tb.querySelectorAll("[data-bren]").forEach((a) => a.addEventListener("click", async (e) => {
    e.preventDefault();
    const b = st.biz.find((x) => x.id === a.dataset.bren), v = prompt("New name:", b.name);
    if (!v || !v.trim()) return;
    const { error } = await db.from("businesses").update({ name: v.trim().slice(0, 60) }).eq("id", b.id);
    if (error) return alert("Couldn't rename: " + error.message);
    b.name = v.trim().slice(0, 60); openBusinesses();
  }));
  tb.querySelectorAll("[data-bdel]").forEach((a) => a.addEventListener("click", async (e) => {
    e.preventDefault();
    const b = st.biz.find((x) => x.id === a.dataset.bdel);
    if (!confirm(`Remove "${b.name}"? Stores and charges marked for it go back to "Personal or business?".`)) return;
    const { error } = await db.from("businesses").delete().eq("id", b.id);
    if (error) return alert("Couldn't remove: " + error.message);
    st.biz = st.biz.filter((x) => x.id !== b.id);
    for (const r of Object.values(st.ctx.rules)) if (r.business_id === b.id) { r.kind = null; r.business_id = null; r.tax_category = null; }
    openBusinesses();
  }));
}
// ---------- P60: the 🧾+ receipt button (middle of the menu bar) + receipt inbox ----------
// A photo is saved right away (receipt_inbox, private bucket "receipts"), then matched to a bank charge:
// same amount (to the cent) from 3 days before to 10 days after the receipt date. Not in the bank yet = it waits
// and the app keeps looking; Paid cash = a 'cash' charge for the tax report.
const receiptPicker = Object.assign(document.createElement("input"), { type: "file", accept: "image/*,application/pdf" });
receiptPicker.addEventListener("change", () => { const f = receiptPicker.files[0]; receiptPicker.value = ""; if (f) newReceipt(f); });
function showBoardTab() {
  const on = fromWallet ? "wallet" : "board";   // P67: pages opened from the Wallet keep the Wallet lit
  document.querySelectorAll("nav button[data-tab]").forEach((x) => x.classList.toggle("on", x.dataset.tab === on));
  ["board", "bills", "notes", "wallet", "me"].forEach((t) => $("tab-" + t).classList.toggle("hidden", t !== "board"));
}
async function ensureSpendData() { if (!spendState.ctx) await loadSpendData(0); }
async function newReceipt(file) {
  showBoardTab();
  $("tab-board").innerHTML = `<h2>New receipt</h2><div class="sub">Saving the photo…</div>`;
  window.scrollTo(0, 0);
  try {
    const isPdf = file.type === "application/pdf";
    if (isPdf && file.size > 10 * 1048576) throw new Error("PDF is over 10 MB");
    const body = isPdf ? file : await scaledJpeg(file, 2000);
    const path = `${me.id}/r_${Date.now()}.${isPdf ? "pdf" : "jpg"}`;
    const up = await db.storage.from("receipts").upload(path, body, { contentType: isPdf ? "application/pdf" : "image/jpeg" });
    if (up.error) throw up.error;
    const { data, error } = await db.from("receipt_inbox").insert({ path, receipt_date: localISO(new Date()) }).select("*").single();
    if (error) throw error;
    await ensureSpendData();
    await openReceiptForm(data, isPdf ? null : URL.createObjectURL(body));
    readReceiptPhoto(data);   // P61: fill in store / date / total from the photo
  } catch (err) {
    $("tab-board").innerHTML = `<h2>New receipt</h2><div class="err">Couldn't save it: ${esc(err.message || String(err))}</div><button class="btn ghost" id="rcfBack">Back</button>`;
    $("rcfBack").addEventListener("click", loadBoard);
  }
}
// charges that could be this receipt: mine (or my partner's / joint) accounts, money out, near the date
function receiptCandidates(total, day, not) {
  const st = spendState, ctx = st.ctx, mine = new Set([me.id, ctx.partner].filter(Boolean));
  const base = new Date((day || localISO(new Date())) + "T12:00:00").getTime();
  const taken = new Set(st.inbox?.filter((r) => r.status === "matched").map((r) => r.account_id + "|" + r.tx_id) || []);
  const list = st.allTxs.filter((t) => {
    const a = ctx.accts[t.account_id] || {};
    if (!(mine.has(a.owner_id) || mine.has(a.co_owner_id)) || Number(t.amount) >= 0) return false;
    const dd = (new Date(t.posted).getTime() - base) / 86400000;
    return dd >= -3 && dd <= 10;
  });
  const no = new Set(not || []);   // P88: charges the person already said are not this receipt
  const exact = total > 0 ? list.filter((t) => Math.abs(-Number(t.amount) - total) < 0.005 && !no.has(t.account_id + "|" + t.id)) : [];
  const near = (t) => Math.abs(new Date(t.posted).getTime() - base);
  return { exact: exact.sort((a, b) => near(a) - near(b)), others: list.filter((t) => !exact.includes(t)).sort((a, b) => near(a) - near(b)).slice(0, 12), taken, no };
}
let rcForm = null;
// P61: the server reads the photo (Claude) and sends back store, date, total and a few words on what was bought.
// Only fills boxes the person hasn't typed in yet; they check it and tap Save as before.
async function readReceiptPhoto(rec) {
  if (!rcForm || rcForm.rec !== rec) return;
  rcForm.reading = "Reading the receipt…";
  redrawReceiptForm();
  let res;
  try {
    const { data, error } = await db.functions.invoke("notify", { body: { type: "readreceipt", id: rec.id } });
    res = error ? { error: "Couldn't read it" } : data;
  } catch { res = { error: "Couldn't read it" }; }
  if (!rcForm || rcForm.rec !== rec) return;   // they already left this page
  if (res?.error) { rcForm.reading = res.error + " - type it in below."; redrawReceiptForm(); return; }
  keepReceiptForm?.();
  if (res.store && !rec.store) rec.store = res.store;
  if (res.total && !(Number(rec.total) > 0)) rec.total = res.total;
  if (res.receipt_date && !rcForm.dateTyped) rec.receipt_date = res.receipt_date;
  if (res.summary && !rec.note) rec.note = res.summary;
  rcForm.reading = "✓ Read from the photo - please check it.";
  if (!rcForm.userPicked) { rcForm.auto = true; if (rcForm.pick && rcForm.pick !== "cash") rcForm.pick = null; }
  if (!$("rfSave")) return;
  const y = window.scrollY; drawReceiptForm(); window.scrollTo(0, y);   // P62: draw straight away - redrawing first re-read the empty boxes
}
let keepReceiptForm = null;
function redrawReceiptForm() {
  if (!rcForm || !$("rfSave")) return;
  keepReceiptForm?.();
  const y = window.scrollY; drawReceiptForm(); window.scrollTo(0, y);
}
async function openReceiptForm(rec, localUrl) {
  await ensureSpendData();
  rcForm = { rec, pick: rec.status === "matched" ? rec.account_id + "|" + rec.tx_id : rec.status === "cash" ? "cash" : null, img: localUrl, auto: rec.status === "waiting" };
  if (!rcForm.img && !/\.pdf$/i.test(rec.path)) {
    const { data } = await db.storage.from("receipts").createSignedUrl(rec.path, 3600);
    rcForm.img = data?.signedUrl || null;
  }
  if (!sameMoneyId(rec.owner_id)) return drawFamilyReceipt();   // P94
  drawReceiptForm();
  window.scrollTo(0, 0);
}
function drawReceiptForm() {
  const f = rcForm, r = f.rec, st = spendState;
  const total = parseFloat(String(r.total ?? "").replace(/[$,]/g, "")) || 0;
  const c = receiptCandidates(total, r.receipt_date, r.not_tx);
  // one exact match: pick it - but never over the person's own choice (P88)
  if (f.auto && !f.userPicked && !f.pick && c.exact.length === 1) f.pick = c.exact[0].account_id + "|" + c.exact[0].id;
  const u = r.kind === "business" && r.business_id ? "biz:" + r.business_id : r.kind === "personal" ? "personal" : "";
  const b = r.kind === "business" ? st.biz.find((x) => x.id === r.business_id) : null;
  const opt = (val, inner, extra = "") => `<label class="row" style="padding:7px 0;border-top:1px solid rgba(255,255,255,.06);gap:10px;cursor:pointer">
      <input type="radio" name="rcPick" value="${esc(val)}" ${(f.pick || "") === val ? "checked" : ""} style="width:auto;min-height:0;margin:0">${inner}${extra}</label>`;
  const txOpt = (t, tag) => opt(t.account_id + "|" + t.id, `<div class="grow"><div style="font-weight:600">${esc(t.payee || t.description || "—")}${tag || ""}</div>
      <div class="sub" style="margin:0">${fmtDate(localISO(new Date(t.posted)))} · ${esc(acctName(t.account_id))}${c.taken.has(t.account_id + "|" + t.id) ? " · already has a receipt" : ""}${c.no.has(t.account_id + "|" + t.id) ? " · you said not this one" : ""}</div></div><div class="amt">${money(-t.amount)}</div>`);
  $("tab-board").innerHTML = `<h2>${r.status === "waiting" && !r.store && !r.total ? "New receipt" : "Receipt"}</h2>
    ${f.img ? `<img src="${esc(f.img)}" alt="receipt" style="width:100%;max-height:280px;object-fit:contain;border-radius:10px;background:#000">` : `<div class="card sub">📄 PDF receipt saved</div>`}
    <div class="sub" style="margin:8px 0 0;color:var(--paid)">✓ Saved. Fill in what you can - the total is what finds the bank charge.</div>
    ${f.reading ? `<div class="sub" style="margin:4px 0 0;${/^✓/.test(f.reading) ? "color:var(--paid)" : /…$/.test(f.reading) ? "" : "color:#F2C14E"}">${esc(f.reading)}</div>` : ""}
    <label class="sub" style="display:block;margin-top:10px">Total paid ($)</label><input id="rfTotal" inputmode="decimal" value="${r.total ?? ""}" placeholder="42.18">
    <div class="row" style="gap:8px"><div class="grow"><label class="sub" style="display:block;margin-top:10px">Date on the receipt</label><input type="date" id="rfDate" value="${r.receipt_date || ""}"></div>
      <div class="grow"><label class="sub" style="display:block;margin-top:10px">Store</label><input id="rfStore" maxlength="120" value="${esc(r.store || "")}" placeholder="Meijer"></div></div>
    <label class="sub" style="display:block;margin-top:10px">Personal or business?</label>
    <select id="rfUse">${useOptions(u, null, true)}</select>
    ${b ? `<select id="rfTax" style="margin-top:6px"><option value="">Tax category?</option>${(b.tax_cats || []).map((x) => `<option ${x === r.tax_category ? "selected" : ""}>${esc(x)}</option>`).join("")}</select>` : ""}
    ${b && !sameMoneyId(b.owner_id) ? `<div class="check" style="margin-top:10px"><input type="checkbox" id="rfBack" ${r.pay_back ? "checked" : ""}><label for="rfBack" style="margin:0;color:var(--text)">I paid with my own money - pay me back (${esc(people[b.owner_id]?.display_name ?? "the owner")} will see it)</label></div>
      ${r.pay_back && r.paid_back_on ? `<div class="sub" style="margin:4px 0 0;color:var(--paid)">✓ Paid back ${esc(fmtDate(r.paid_back_on))}</div>` : ""}` : ""}
    <label class="sub" style="display:block;margin-top:10px">Note for your accountant (optional)</label><input id="rfNote" maxlength="300" value="${esc(r.note || "")}">
    <h3 style="margin-top:18px">Which bank charge is it?</h3>
    <div class="card" style="padding:4px 14px">
      ${c.exact.map((t) => txOpt(t, ` <span class="ptag" style="background:rgba(127,224,138,.18);color:#8FE39A">same amount</span>`)).join("")}
      ${opt("", `<div class="grow"><div style="font-weight:600">Not in the bank yet</div><div class="sub" style="margin:0">Keep it waiting - the app looks again when new bank charges come in</div></div>`)}
      ${opt("cash", `<div class="grow"><div style="font-weight:600">Paid cash / not a linked bank</div><div class="sub" style="margin:0">Counts as its own charge (needs the total)</div></div>`)}
      ${(() => { const cur = f.pick && f.pick !== "cash" && ![...c.exact, ...c.others].some((t) => t.account_id + "|" + t.id === f.pick) ? st.allTxs.find((t) => t.account_id + "|" + t.id === f.pick) : null; return cur ? txOpt(cur, ` <span class="ptag" style="background:rgba(127,168,249,.18);color:#9FBEFA">picked now</span>`) : ""; })()}
      ${c.others.length ? `<details style="padding:6px 0"><summary class="sub" style="cursor:pointer">Other charges around that date (${c.others.length})</summary>${c.others.map((t) => txOpt(t)).join("")}</details>` : ""}
    </div>
    <button class="btn" id="rfSave">Save receipt</button>
    <button class="btn ghost" id="rfList">All receipts</button>
    <a href="#" class="hlink" id="rfDel" style="color:var(--red);display:block;text-align:center;margin-top:10px">Delete this receipt</a>
    <div class="err" id="rfErr"></div>`;
  const keep = () => {   // keep typed values when the list redraws
    r.total = $("rfTotal").value.trim() === "" ? null : (parseFloat($("rfTotal").value.replace(/[$,]/g, "")) || null);
    r.receipt_date = $("rfDate").value || null; r.store = $("rfStore").value.trim() || null; r.note = $("rfNote").value.trim() || null;
    if ($("rfTax")) r.tax_category = $("rfTax").value || null;
    r.pay_back = $("rfBack") ? $("rfBack").checked : false;   // P95: only for someone else's (family) business
    const sel = document.querySelector('input[name="rcPick"]:checked'); f.pick = sel ? sel.value : f.pick;
  };
  keepReceiptForm = keep;
  const redraw = () => { keep(); if (!f.userPicked) { f.auto = true; if (f.pick && f.pick !== "cash") f.pick = null; } const y = window.scrollY; drawReceiptForm(); window.scrollTo(0, y); };
  $("rfTotal").addEventListener("change", redraw);
  $("rfDate").addEventListener("change", () => { f.dateTyped = true; redraw(); });
  $("rfUse").addEventListener("change", async () => {
    keep();
    const fields = await pickUse($("rfUse").value, null);
    if (fields) { r.kind = fields.kind; r.business_id = fields.business_id; r.tax_category = fields.tax_category; }
    drawReceiptForm();
  });
  document.querySelectorAll('input[name="rcPick"]').forEach((x) => x.addEventListener("change", () => { f.pick = x.value; f.auto = false; f.userPicked = true; }));
  $("rfList").addEventListener("click", () => openReceiptInbox());
  $("rfDel").addEventListener("click", async (e) => {
    e.preventDefault();
    if (!confirm("Delete this receipt photo? (If it was attached to a charge it comes off that charge too.)")) return;
    await detachReceipt(r);
    await db.storage.from("receipts").remove([r.path]);
    const { error } = await db.from("receipt_inbox").delete().eq("id", r.id);
    if (error) return ($("rfErr").textContent = "Couldn't delete: " + error.message);
    openReceiptInbox();
  });
  $("rfSave").addEventListener("click", async () => {
    keep();
    $("rfSave").disabled = true;
    const err = await saveReceipt(r, f.pick);
    if (err) { $("rfSave").disabled = false; return ($("rfErr").textContent = err); }
    openReceiptInbox(r.id);
  });
}
// P94: a receipt someone in the family filed to my business - I can set its tax category or take it off my business
function drawFamilyReceipt() {
  const r = rcForm.rec, b = spendState.biz.find((x) => x.id === r.business_id);
  const who = esc(people[r.owner_id]?.display_name ?? "Someone in the family");
  $("tab-board").innerHTML = `<h2>Receipt from ${who}</h2>
    ${rcForm.img ? `<img src="${esc(rcForm.img)}" alt="receipt" style="width:100%;max-height:320px;object-fit:contain;border-radius:10px;background:#000">` : `<div class="card sub">📄 PDF receipt</div>`}
    <div class="card"><div class="name">${esc(r.store || "Receipt")}${r.total ? " · " + money(r.total) : ""}</div>
      <div class="sub" style="margin:4px 0 0">${r.receipt_date ? esc(fmtDate(r.receipt_date)) + " · " : ""}${r.status === "matched" ? "on " + who + "'s bank charge" : r.status === "cash" ? "paid cash / other" : "waiting for " + who + "'s bank"}</div>
      ${r.note ? `<div class="sub" style="margin:4px 0 0">${esc(r.note)}</div>` : ""}
      <div class="sub" style="margin:6px 0 0">${who} added this for <b>${esc(b?.name || "your business")}</b>. Only ${who} can change the amount, date or photo.</div></div>
    ${r.pay_back ? `<div class="card row" style="margin-top:10px;${r.paid_back_on ? "" : "border:1px solid rgba(242,193,78,.5)"}"><div style="font-size:24px">💵</div>
      <div class="grow"><div style="font-weight:700">${r.paid_back_on ? `Paid back ${esc(fmtDate(r.paid_back_on))}` : `Pay ${who} back ${r.total ? money(r.total) : ""}`}</div>
      <div class="sub" style="margin:0">${who} paid for this with their own money.</div></div>
      <button class="stitchbtn" id="frPaid">${r.paid_back_on ? "Undo" : "Mark paid back"}</button></div>` : ""}
    ${b ? `<label class="sub" style="display:block;margin-top:10px">Tax category</label>
      <select id="frTax"><option value="">Not sorted yet</option>${(b.tax_cats || []).map((x) => `<option ${x === r.tax_category ? "selected" : ""}>${esc(x)}</option>`).join("")}</select>
      <button class="btn" id="frSave">Save the category</button>` : ""}
    <button class="btn ghost" id="frOff">Not for my business - take it off</button>
    <button class="btn ghost" id="frList">All receipts</button><div class="err" id="frErr"></div>`;
  window.scrollTo(0, 0);
  const fix = async (tax, remove) => {
    const { error } = await db.rpc("business_receipt_fix", { p_receipt: r.id, p_tax: tax, p_remove: remove });
    if (error) return ($("frErr").textContent = "Couldn't save: " + error.message);
    const g = spendState.ctx?.tags?.[r.account_id + "|" + r.tx_id];
    if (remove) { if (g && g.business_id === r.business_id) Object.assign(g, { kind: null, business_id: null, tax_category: null }); openReceiptInbox(); }
    else { r.tax_category = tax || null; if (g && g.business_id === r.business_id) g.tax_category = tax || null; openReceiptInbox(r.id); }
  };
  $("frSave")?.addEventListener("click", () => fix($("frTax").value, false));
  $("frPaid")?.addEventListener("click", async () => {   // P95
    const paid = !r.paid_back_on;
    $("frPaid").disabled = true;
    const { error } = await db.rpc("business_receipt_paid_back", { p_receipt: r.id, p_paid: paid });
    if (error) { $("frPaid").disabled = false; return ($("frErr").textContent = "Couldn't save: " + error.message); }
    r.paid_back_on = paid ? localISO(new Date()) : null;
    drawFamilyReceipt();
  });
  $("frOff").addEventListener("click", () => { if (confirm(`Take this receipt off ${b?.name || "your business"}? It stays ${who}'s receipt.`)) fix(null, true); });
  $("frList").addEventListener("click", () => openReceiptInbox());
}
// take the photo off the charge it was attached to (before re-filing or deleting)
async function detachReceipt(r) {
  const tags = spendState.ctx?.tags || {};
  if (r.status === "matched" || r.status === "cash") {
    const id = r.account_id + "|" + r.tx_id, g = tags[id];
    if (r.status === "cash") { await db.from("bank_tx_tags").delete().eq("account_id", "cash").eq("tx_id", r.tx_id); delete tags[id]; return; }
    if (g) {
      const paths = (g.receipt_paths || []).filter((p) => p !== r.path);
      await db.from("bank_tx_tags").update({ set_by: me.id, receipt_paths: paths, updated_at: new Date().toISOString() }).eq("account_id", r.account_id).eq("tx_id", r.tx_id);
      g.receipt_paths = paths;
    }
  }
}
async function saveReceipt(r, pick) {
  const st = spendState, tags = st.ctx.tags;
  if (pick === "cash" && !(Number(r.total) > 0)) return "Type the total first (a cash receipt needs an amount).";
  const was = r.status === "matched" ? r.account_id + "|" + r.tx_id : r.status === "cash" ? "cash" : "";
  if (was !== (pick || "") || r.status === "cash") await detachReceipt(r);
  // P88: remember the charges this receipt is NOT - the one it was taken off, and any same-amount charge passed over
  // for "Not in the bank yet" - so the app stops suggesting them; the charge picked now is never on that list
  const not = new Set(r.not_tx || []);
  if (was && was !== "cash" && was !== (pick || "")) not.add(was);
  if (!pick) receiptCandidates(Number(r.total) || 0, r.receipt_date, r.not_tx).exact.forEach((t) => not.add(t.account_id + "|" + t.id));
  if (pick) not.delete(pick);
  const use = r.kind ? { kind: r.kind, business_id: r.business_id || null, tax_category: r.tax_category || null } : {};
  let status = "waiting", account_id = null, tx_id = null;
  if (pick === "cash") {
    tx_id = r.status === "cash" ? r.tx_id : crypto.randomUUID();
    const row = { account_id: "cash", tx_id, set_by: me.id, kind: r.kind || "personal", business_id: r.business_id || null, tax_category: r.tax_category || null,
      posted: new Date((r.receipt_date || localISO(new Date())) + "T12:00:00").toISOString(), amount: -Math.abs(Number(r.total)), payee: r.store || "Cash receipt",
      note: r.note, receipt_paths: [r.path], updated_at: new Date().toISOString() };
    const { error } = await db.from("bank_tx_tags").upsert(row, { onConflict: "account_id,tx_id" });
    if (error) return "Couldn't save: " + error.message;
    tags["cash|" + tx_id] = row; status = "cash"; account_id = "cash";
  } else if (pick) {
    [account_id, tx_id] = pick.split("|");
    const t = st.allTxs.find((x) => x.account_id === account_id && x.id === tx_id);
    const g = tags[pick];
    const paths = [...new Set([...(g?.receipt_paths || []), r.path])];
    // the charge takes the receipt's Personal/Business choice only if the charge has none of its own yet
    const extra = !g?.kind && r.kind ? use : {};
    const res = g
      ? await db.from("bank_tx_tags").update({ set_by: me.id, receipt_paths: paths, ...extra, ...(r.note && !g.note ? { note: r.note } : {}), updated_at: new Date().toISOString() }).eq("account_id", account_id).eq("tx_id", tx_id)
      : await db.from("bank_tx_tags").insert({ account_id, tx_id, set_by: me.id, kind: null, ...extra, note: r.note, receipt_paths: paths, posted: t?.posted, amount: t?.amount, payee: t?.payee || t?.description });
    if (res.error) return "Couldn't attach it: " + res.error.message;
    tags[pick] = { ...(g || { account_id, tx_id, kind: null, posted: t?.posted, amount: t?.amount, payee: t?.payee || t?.description }), ...extra, receipt_paths: paths };
    status = "matched";
  }
  const fields = { store: r.store, total: r.total, receipt_date: r.receipt_date, kind: r.kind || null, business_id: r.business_id || null,
    tax_category: r.tax_category || null, note: r.note, status, account_id, tx_id };
  const famBiz = r.kind === "business" && r.business_id && !sameMoneyId(st.biz.find((x) => x.id === r.business_id)?.owner_id);
  let { error } = await db.from("receipt_inbox").update({ ...fields, not_tx: [...not], pay_back: !!(r.pay_back && famBiz) }).eq("id", r.id);
  if (error && /not_tx|pay_back/.test(error.message)) ({ error } = await db.from("receipt_inbox").update(fields).eq("id", r.id));   // database v44/v46 not run yet
  if (error) return "Couldn't save: " + error.message;
  Object.assign(r, { status, account_id, tx_id, not_tx: [...not] });
  return null;
}
// all receipts: waiting ones first (with any bank charge that now matches), then the latest filed ones
async function openReceiptInbox(justSaved) {
  showBoardTab();
  $("tab-board").innerHTML = `<h2>Receipts</h2><div class="sub">Loading…</div>`;
  await ensureSpendData();
  const { data, error } = await db.from("receipt_inbox").select("*").order("created_at", { ascending: false }).limit(200);
  if (error) { $("tab-board").innerHTML = `<h2>Receipts</h2><div class="err">${esc(error.message)}</div>`; return; }
  const st = spendState; st.inbox = data || [];
  const minesR = st.inbox.filter((r) => sameMoneyId(r.owner_id)), famR = st.inbox.filter((r) => !sameMoneyId(r.owner_id));   // P94
  const waiting = minesR.filter((r) => r.status === "waiting"), filed = minesR.filter((r) => r.status !== "waiting").slice(0, 30);
  const { data: urls } = st.inbox.length ? await db.storage.from("receipts").createSignedUrls(st.inbox.filter((r) => !/\.pdf$/i.test(r.path)).map((r) => r.path), 3600) : { data: [] };
  const url = Object.fromEntries((urls || []).map((u) => [u.path, u.signedUrl]));
  const thumb = (r) => url[r.path] ? `<img src="${esc(url[r.path])}" alt="" style="width:48px;height:60px;object-fit:cover;border-radius:6px;background:#000">` : `<div style="width:48px;height:60px;border-radius:6px;background:rgba(255,255,255,.08);display:flex;align-items:center;justify-content:center">📄</div>`;
  const who = (r) => r.owner_id !== me.id ? ` · ${esc(people[r.owner_id]?.display_name ?? "")}` : "";
  const label = (r) => `${esc(r.store || "Receipt")}${r.total ? " · " + money(r.total) : ""}`;
  const row = (r, right) => `<div class="card row" data-rcid="${r.id}" style="cursor:pointer;gap:12px;padding:10px 12px;${r.id === justSaved ? "border:1px solid var(--accent)" : ""}">${thumb(r)}
      <div class="grow"><div style="font-weight:600">${label(r)}</div><div class="sub" style="margin:0">${r.receipt_date ? fmtDate(r.receipt_date) : ""}${who(r)}${r.kind === "business" ? " · " + esc(bizName(r.business_id)) : ""}</div>${right || ""}</div></div>`;
  const found = (r) => { const c = receiptCandidates(Number(r.total) || 0, r.receipt_date, r.not_tx); return r.total && c.exact.length ? c.exact.filter((t) => !c.taken.has(t.account_id + "|" + t.id)) : []; };
  $("tab-board").innerHTML = `<h2 class="row" style="justify-content:space-between">Receipts <a href="#" class="hlink" id="riAdd">+ Add</a></h2>
    ${justSaved ? `<div class="sub" style="color:var(--paid)">✓ Saved.</div>` : ""}
    <h3>Waiting for the bank (${waiting.length})</h3>
    ${waiting.map((r) => { const m = found(r); return row(r, m.length ? `<div style="margin-top:6px"><button class="btn" data-rimatch="${r.id}" data-tx="${esc(m[0].account_id + "|" + m[0].id)}" style="padding:6px 10px;min-height:0;font-size:13px;width:auto">✓ Found it: ${esc(m[0].payee || m[0].description || "")} ${fmtDate(localISO(new Date(m[0].posted)))} - attach</button></div>` : `<div class="sub" style="margin:2px 0 0">${r.total ? "No matching bank charge yet" : "Add the total so the app can find the bank charge"}</div>`); }).join("") || `<div class="card sub">None - every receipt is filed.</div>`}
    <h3 style="margin-top:16px">Filed</h3>
    ${filed.map((r) => row(r, `<div class="sub" style="margin:2px 0 0">${r.status === "cash" ? "Cash / other" : "✓ on the bank charge"}${r.pay_back ? (r.paid_back_on ? " · ✓ paid back" : " · waiting to be paid back") : ""}</div>`)).join("") || `<div class="card sub">Nothing filed yet.</div>`}
    ${famR.length ? `<h3 style="margin-top:16px">From the family, for my business (${famR.length})</h3>` + (() => {
      const owe = {};   // P95: still to pay back, per person
      famR.filter((r) => r.pay_back && !r.paid_back_on).forEach((r) => { owe[r.owner_id] = (owe[r.owner_id] || 0) + Number(r.total || 0); });
      return Object.entries(owe).map(([id, amt]) => `<div class="card row" style="padding:10px 14px;border:1px solid rgba(242,193,78,.5)"><div style="font-size:22px">💵</div><div class="grow"><b>Pay ${esc(people[id]?.display_name ?? "family")} back ${money(amt)}</b><div class="sub" style="margin:0">Open each receipt to mark it paid back</div></div></div>`).join("");
    })() + famR.map((r) => row(r, `<div class="sub" style="margin:2px 0 0">${r.status === "cash" ? "Cash / other" : r.status === "matched" ? "✓ on their bank charge" : "Waiting for their bank"}${r.tax_category ? " · " + esc(r.tax_category) : " · tap to pick a tax category"}${r.pay_back ? (r.paid_back_on ? " · ✓ paid back" : ` · <b style="color:#F2C14E">pay back ${money(r.total)}</b>`) : ""}</div>`)).join("") : ""}
    <div class="sub">Tap the 🧾 button at the bottom any time to add one. Receipts are private (you${st.ctx.partner ? " and " + esc(people[st.ctx.partner]?.display_name ?? "your partner") : ""}).</div>
    <button class="btn ghost" id="riBack">Home</button><div class="err" id="riErr"></div>`;
  window.scrollTo(0, 0);
  const tb = $("tab-board");
  $("riBack").addEventListener("click", loadBoard);
  $("riAdd").addEventListener("click", (e) => { e.preventDefault(); receiptPicker.click(); });
  tb.querySelectorAll("[data-rcid]").forEach((el) => el.addEventListener("click", (e) => {
    if (e.target.closest("[data-rimatch]")) return;
    const r = st.inbox.find((x) => x.id === el.dataset.rcid);
    openReceiptForm(r, null);
  }));
  tb.querySelectorAll("[data-rimatch]").forEach((bt) => bt.addEventListener("click", async (e) => {
    e.stopPropagation(); bt.disabled = true;
    const r = st.inbox.find((x) => x.id === bt.dataset.rimatch);
    const err = await saveReceipt(r, bt.dataset.tx);
    if (err) { bt.disabled = false; return ($("riErr").textContent = err); }
    openReceiptInbox(r.id);
  }));
}
// Home: a small card when receipts are waiting (and say so when one found its bank charge)
async function fillReceiptNudge() {
  const el = $("rcNudge");
  if (!el) return;
  const { data } = await db.from("receipt_inbox").select("id,total").eq("status", "waiting").in("owner_id", [me.id, member?.linked_with].filter(Boolean)).limit(50);
  if (!data?.length || !$("rcNudge")) return;
  $("rcNudge").innerHTML = `<div class="card row" id="rcNudgeCard" style="cursor:pointer;margin-top:14px;padding:12px 14px">
      <div style="width:46px;height:46px;border-radius:23px;background:rgba(127,168,249,.15);display:flex;align-items:center;justify-content:center;font-size:22px">🧾</div>
      <div class="grow"><div style="font-weight:700">${data.length} receipt${data.length > 1 ? "s" : ""} waiting</div><div class="sub" style="margin:0">Tap to match ${data.length > 1 ? "them" : "it"} to the bank charge</div></div>
      <span style="font-size:24px;color:#8A919E">›</span></div>`;
  $("rcNudgeCard").addEventListener("click", () => openReceiptInbox());
}
// P44: all my visible accounts on one page; tap one for its transactions
// P91: my own accounts (mine or joint with me) up front; the rest of the family's behind a button
const myAcct = (a) => a.owner_id === me.id || a.co_owner_id === me.id;
function openBankList(data, showFamily = false) {
  const row = (a) => `<div class="card row" data-acct2="${esc(a.id)}" style="cursor:pointer">
      <div class="grow"><div class="name">${esc(acctLabel(a))}</div>
      <div class="sub" style="margin:0">${a.co_owner_id ? esc([people[a.owner_id]?.display_name, people[a.co_owner_id]?.display_name].filter(Boolean).join(" & ")) + " · joint · " : a.owner_id && a.owner_id !== me.id ? esc(people[a.owner_id]?.display_name ?? "") + " · " : ""}${a.balance_date ? "as of " + esc(agoText(a.balance_date)) : ""}</div></div>
      <div class="amt" style="${Number(a.balance) < 0 ? "color:var(--red)" : ""}">${money(a.balance)}</div></div>`;
  const mine = data.filter(myAcct), fam = data.filter((a) => !myAcct(a));
  $("tab-board").innerHTML = `<h2 class="row" style="justify-content:space-between">My accounts <a href="#" id="blSpend" class="hlink">Spending ›</a></h2>` +
    (mine.length ? mine.map(row).join("") : `<div class="card sub">No accounts of your own linked. Tap your photo › Banking to link one.</div>`) +
    (fam.length ? `<details class="drawer" ${showFamily ? "open" : ""} style="margin-top:16px"><summary><div class="dicon">👪</div><div class="grow"><div class="dtitle">Family's accounts</div>
      <div class="sub" style="margin:0">${fam.length} account${fam.length === 1 ? "" : "s"} shared with you</div></div><span class="chev">›</span></summary>
      <div class="dbody">${fam.map(row).join("")}</div></details>` : "") +
    `<button class="btn ghost" data-back="1">Back</button>`;
  window.scrollTo(0, 0);
  $("tab-board").querySelector("[data-back]").addEventListener("click", loadBoard);
  $("blSpend").addEventListener("click", (e) => { e.preventDefault(); openSpending(0); });
  $("tab-board").querySelectorAll("[data-acct2]").forEach((r) => r.addEventListener("click", () => openBankAccount(data.find((a) => a.id === r.dataset.acct2))));
}
async function openBankAccount(a) {
  $("tab-board").innerHTML = `<h2>${esc(acctLabel(a))}</h2><div class="card"><div class="sub">Balance</div><div class="big">${money(a.balance)}</div>
    ${a.available != null ? `<div class="sub">Available ${money(a.available)}</div>` : ""}</div><div id="txList" class="sub">Loading…</div><button class="btn ghost" data-back="1">Back</button>`;
  window.scrollTo(0, 0);
  $("tab-board").querySelector("[data-back]").addEventListener("click", loadBoard);
  const { data } = await db.from("bank_transactions").select("id,account_id,posted,amount,description,payee,pending").eq("account_id", a.id).order("posted", { ascending: false }).limit(150);
  (data || []).forEach((t) => chargeLookup.set(t.account_id + "|" + t.id, t));
  $("txList").innerHTML = (data || []).length ? data.map((t) => `<div class="card row" style="padding:10px 14px">
      <div class="grow"><div style="font-weight:600">${esc(t.payee || t.description || "—")}</div>
      <div class="sub" style="margin:0">${t.posted ? fmtDate(localISO(new Date(t.posted))) : ""}${t.pending ? " · pending" : ""}${t.payee && t.description && t.payee !== t.description ? " · " + esc(t.description) : ""}
        ${Number(t.amount) < 0 ? " · " + `<a href="#" class="hlink" data-cact="${esc(t.account_id + "|" + t.id)}" style="white-space:nowrap">⊕ Bill / budget</a>` : ""}</div></div>
      <div class="amt" style="color:${Number(t.amount) < 0 ? "var(--text)" : "var(--paid)"}">${Number(t.amount) > 0 ? "+" : ""}${money(t.amount)}</div></div>`).join("")
    : `<div class="card sub">No transactions in the last few months.</div>`;
}
async function paintBank() {
  const [{ data: links }, { data: accts }] = await Promise.all([
    db.from("bank_links").select("id,last_sync,last_error,created_at"),
    db.from("bank_accounts").select("id,link_id,org_name,name,balance,owner_id,co_owner_id,joint_asked,visibility,hidden,show_on_tv").order("org_name"),
  ]);
  const myLinks = links || [];
  const mine = new Set(myLinks.map((l) => l.id));
  $("bankSync").classList.toggle("hidden", !myLinks.length);
  // P44: banks can only be added on SimpleFIN's own site; the existing link picks them up
  $("bankAdd").classList.toggle("hidden", !myLinks.length);
  $("bankAddHint").classList.toggle("hidden", !myLinks.length);
  const last = myLinks.map((l) => l.last_sync).filter(Boolean).sort().pop();
  const err = myLinks.map((l) => l.last_error).filter(Boolean)[0];
  $("bankState").innerHTML = !myLinks.length
    ? "Link your bank through SimpleFIN to see balances and transactions here (view only). You choose who else can see each account."
    : `Linked ✓ · ${(accts || []).filter((a) => mine.has(a.link_id)).length} accounts${last ? " · checked " + esc(agoText(last)) : ""}. Checks every morning.` +
      (err ? `<br><span style="color:var(--red)">${esc(err)}</span>` : "");
  const fam = familyList();
  const canEdit = (a) => a.owner_id === me.id || a.co_owner_id === me.id || mine.has(a.link_id);
  const editable = (accts || []).filter(canEdit);
  // P38: people who share money (Me tab > Shared money) get asked once per account: is it joint?
  const ask = editable.filter((a) => !a.joint_asked && !a.co_owner_id && people[a.owner_id]?.linked_with && people[people[a.owner_id].linked_with]);
  const askHtml = ask.map((a) => {
    const partner = people[people[a.owner_id].linked_with];
    return `<div class="card" style="margin-top:12px;border:1px solid var(--accent)"><div style="font-weight:600">Is ${esc(acctLabel(a))} a joint account with ${esc(partner.display_name)}?</div>
      <div class="sub" style="margin:4px 0 8px">Joint accounts show for both of you, on the phones and the TVs.</div>
      <div class="row" style="gap:8px"><button class="btn" data-joint="${esc(a.id)}" data-partner="${partner.id}" style="margin:0">Yes, joint</button>
      <button class="btn ghost" data-notjoint="${esc(a.id)}" style="margin:0">No, just ${esc(people[a.owner_id].display_name)}'s</button></div></div>`;
  }).join("");
  const shown = editable.filter((a) => !a.hidden);
  const bankTotal = shown.reduce((t, a) => t + Number(a.balance || 0), 0);
  if ($("bankLine")) $("bankLine").textContent = editable.length ? `${shown.length} account${shown.length === 1 ? "" : "s"} · ${money(bankTotal)} · shared money` : "Link your bank · shared money";
  $("bankAccts").innerHTML = askHtml + editable.map((a) => `<details class="acct" style="border-top:1px solid rgba(255,255,255,.08);margin-top:6px">
      <summary><div class="grow" style="font-weight:600">${esc(acctLabel(a))}</div><b>${money(a.balance)}</b><span class="chev" style="font-size:20px">›</span></summary>
      <div class="split-row" style="grid-template-columns:1fr 1fr;margin-top:6px">
        <select data-aown="${esc(a.id)}">${fam.map((p) => `<option value="${p.id}" ${p.id === a.owner_id ? "selected" : ""}>Owner: ${esc(p.display_name)}</option>`).join("")}</select>
        <select data-avis="${esc(a.id)}">${Object.entries(VIS).map(([k, t]) => `<option value="${k}" ${k === a.visibility ? "selected" : ""}>${t}</option>`).join("")}</select>
      </div>
      <select data-aco="${esc(a.id)}" style="margin-top:6px"><option value="">Not a joint account</option>${fam.filter((p) => p.id !== a.owner_id).map((p) => `<option value="${p.id}" ${p.id === a.co_owner_id ? "selected" : ""}>Joint with ${esc(p.display_name)}</option>`).join("")}</select>
      <div class="check" style="margin-top:4px"><input type="checkbox" data-ahide="${esc(a.id)}" ${a.hidden ? "checked" : ""}><label style="margin:0;color:var(--text)">Hide on the Board</label></div>
      <div class="check" style="margin-top:2px"><input type="checkbox" data-atv="${esc(a.id)}" ${a.show_on_tv ? "checked" : ""}><label style="margin:0;color:var(--text)">Show on the TV${a.visibility === "everyone" ? "" : " (only works when shared with Everyone)"}</label></div></details>`).join("") +
    myLinks.map((l) => `<button class="btn ghost" data-unbank="${l.id}" style="color:var(--red);margin-top:12px">Unlink this SimpleFIN connection</button>`).join("");
  const save = async (id, fields) => {
    const { error } = await db.from("bank_accounts").update(fields).eq("id", id);
    $("bankErr").textContent = error ? "Couldn't save: " + error.message : "Saved ✓";
    setTimeout(() => ($("bankErr").textContent = ""), 2500);
  };
  $("bankAccts").querySelectorAll("[data-aown]").forEach((x) => x.addEventListener("change", () => save(x.dataset.aown, { owner_id: x.value })));
  $("bankAccts").querySelectorAll("[data-avis]").forEach((x) => x.addEventListener("change", () => save(x.dataset.avis, { visibility: x.value })));
  $("bankAccts").querySelectorAll("[data-ahide]").forEach((x) => x.addEventListener("change", () => save(x.dataset.ahide, { hidden: x.checked })));
  $("bankAccts").querySelectorAll("[data-atv]").forEach((x) => x.addEventListener("change", () => save(x.dataset.atv, { show_on_tv: x.checked })));
  $("bankAccts").querySelectorAll("[data-aco]").forEach((x) => x.addEventListener("change", async () => { await save(x.dataset.aco, { co_owner_id: x.value || null, joint_asked: true }); paintBank(); }));
  $("bankAccts").querySelectorAll("[data-joint]").forEach((x) => x.addEventListener("click", async () => { await save(x.dataset.joint, { co_owner_id: x.dataset.partner, joint_asked: true }); paintBank(); }));
  $("bankAccts").querySelectorAll("[data-notjoint]").forEach((x) => x.addEventListener("click", async () => { await save(x.dataset.notjoint, { joint_asked: true }); paintBank(); }));
  // P37: the TV note under "who can see it" changes when sharing changes
  $("bankAccts").querySelectorAll("[data-avis]").forEach((x) => x.addEventListener("change", () => setTimeout(paintBank, 400)));
  $("bankAccts").querySelectorAll("[data-unbank]").forEach((x) => x.addEventListener("click", async () => {
    if (!confirm("Unlink this SimpleFIN connection? Its accounts and transactions come off the Family Billboard.")) return;
    const { data, error } = await db.functions.invoke("notify", { body: { type: "bankunlink", link_id: x.dataset.unbank } });
    $("bankErr").textContent = error || data?.error ? "Couldn't unlink: " + (data?.error || error.message) : "Unlinked.";
    paintBank();
  }));
}
$("bankLink").addEventListener("click", async () => {
  const token = $("bankToken").value.trim();
  if (token.length < 20) return ($("bankErr").textContent = "Paste the whole setup code from SimpleFIN.");
  $("bankLink").disabled = true;
  $("bankErr").textContent = "Linking… this can take up to a minute.";
  const { data, error } = await db.functions.invoke("notify", { body: { type: "bankclaim", token } });
  $("bankLink").disabled = false;
  if (error || data?.error) return ($("bankErr").textContent = "Couldn't link: " + (data?.error || error.message));
  $("bankToken").value = "";
  $("bankErr").textContent = data?.error ? data.error : `Linked ✓ — ${data?.accounts ?? 0} accounts. Each one starts as "Only the owner"; change who can see it below.`;
  paintBank();
});
$("bankSync").addEventListener("click", async () => {
  $("bankErr").textContent = "Checking the bank…";
  const { data, error } = await db.functions.invoke("notify", { body: { type: "banksync" } });
  $("bankErr").textContent = error || data?.error ? "Couldn't check: " + (data?.error || error.message) : "Done ✓";
  paintBank();
});

// ---------- profile (P2) ----------
const COLORS = ["#7FA8F9", "#E57FA8", "#A98BF5", "#5DC26A", "#F0A04B", "#4FC1B0", "#F2C14E", "#FF8A80"];
let pickedColor = null;

async function avatarUrl(path) {
  if (!path) return null;
  const { data } = await db.storage.from("family-photos").createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

async function paintAvatar(el, m) {
  el.textContent = (m?.display_name ?? "?").slice(0, 1);
  el.style.backgroundColor = m?.color ?? "#8A919E";
  const url = await avatarUrl(m?.avatar_path);
  if (url) { el.style.backgroundImage = `url("${url}")`; el.classList.add("photo"); }
  else { el.style.backgroundImage = ""; el.classList.remove("photo"); }
}

function fillProfile() {
  $("profName").value = member?.display_name ?? "";
  $("profCash").value = member?.cashtag ?? "";
  $("profPhone").value = member?.phone ?? "";
  pickedColor = member?.color ?? COLORS[0];
  $("swatches").innerHTML = COLORS.map((c) => `<button class="sw${c.toLowerCase() === pickedColor.toLowerCase() ? " on" : ""}" style="background:${c}" data-c="${c}" aria-label="Color ${c}"></button>`).join("");
  document.querySelectorAll(".sw").forEach((b) => b.addEventListener("click", () => {
    pickedColor = b.dataset.c;
    document.querySelectorAll(".sw").forEach((x) => x.classList.toggle("on", x === b));
    $("bigAvatar").style.backgroundColor = pickedColor;
  }));
  $("removePhoto").classList.toggle("hidden", !member?.avatar_path);
  paintAvatar($("bigAvatar"), member);
}

$("saveProfile").addEventListener("click", async () => {
  $("profErr").textContent = "";
  let cash = $("profCash").value.trim();
  if (cash && !cash.startsWith("$")) cash = "$" + cash;
  if (cash && !/^\$[A-Za-z][A-Za-z0-9_-]{0,19}$/.test(cash)) { $("profErr").textContent = "A $Cashtag starts with $ and a letter."; return; }
  const name = $("profName").value.trim();
  if (!name) { $("profErr").textContent = "Your name can't be empty."; return; }
  const digits = $("profPhone").value.replace(/\D/g, "");
  if (digits && !(digits.length === 10 || (digits.length === 11 && digits[0] === "1"))) { $("profErr").textContent = "Enter a 10-digit cell number, like 989-555-0123."; return; }
  const phone = digits ? "+1" + digits.slice(-10) : null;
  const { error } = await db.from("members").update({ display_name: name, color: pickedColor, cashtag: cash || null, phone }).eq("id", me.id);
  if (error) { $("profErr").textContent = "Couldn't save: " + error.message; return; }
  Object.assign(member, { display_name: name, color: pickedColor, cashtag: cash || null, phone });
  $("hello").textContent = `Hi, ${name}`;
  paintAvatar($("me"), member);
  $("profErr").style.color = "var(--paid)"; $("profErr").textContent = "Saved ✓";
  paintAvatar($("meSmall"), member);
  if ($("meLine")) $("meLine").textContent = `${name} · ${me.email ?? ""}`;
  setTimeout(() => { $("dProfile").open = false; }, 900);
  setTimeout(() => { $("profErr").textContent = ""; $("profErr").style.color = ""; }, 2500);
});

// shrink any photo to a 320x320 square JPEG before upload
function squareJpeg(file, size = 320) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement("canvas"); c.width = c.height = size;
      c.getContext("2d").drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't read that image"))), "image/jpeg", 0.86);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => reject(new Error("Couldn't read that image"));
    img.src = URL.createObjectURL(file);
  });
}

$("photoInput").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  $("profErr").textContent = "Uploading…";
  try {
    const blob = await squareJpeg(file);
    const path = `${me.id}/avatar-${Date.now()}.jpg`;
    const up = await db.storage.from("family-photos").upload(path, blob, { contentType: "image/jpeg" });
    if (up.error) throw up.error;
    const old = member.avatar_path;
    const { error } = await db.from("members").update({ avatar_path: path }).eq("id", me.id);
    if (error) throw error;
    if (old) await db.storage.from("family-photos").remove([old]);
    member.avatar_path = path;
    fillProfile(); paintAvatar($("me"), member);
    $("profErr").textContent = "";
  } catch (err) {
    $("profErr").textContent = "Upload failed: " + (err.message || err);
  }
  e.target.value = "";
});

$("removePhoto").addEventListener("click", async () => {
  const old = member.avatar_path;
  await db.from("members").update({ avatar_path: null }).eq("id", me.id);
  if (old) await db.storage.from("family-photos").remove([old]);
  member.avatar_path = null;
  fillProfile(); paintAvatar($("me"), member);
});

// ---------- household bills (P3) ----------
const canManage = () => member?.role === "admin" || member?.bill_manager === true;
let editing = null; // bill being edited, or {} for new

let billPrFilter = "all";
let billTap = { id: null, t: 0, timer: null };
const openCards = new Set();
const prTag = (b) => b?.priority === "must" ? `<span class="ptag must">Must have</span>` : b?.priority === "want" ? `<span class="ptag want">Want</span>` : "";
async function loadBills() {
  $("billEditor").classList.add("hidden");
  $("billsList").classList.remove("hidden");
  const monthStart = localISO().slice(0, 8) + "01";
  const ago60 = localISO(new Date(Date.now() - 60 * 86400000));
  const [bills, shares, sample, mine, helps] = await Promise.all([
    db.from("bills").select("id,name,amount,due_date,repeat_kind,repeat_days,split_method,website,logo_url,paid,paid_on,next_bill_id,full_images,admin_id,pay_url,account_number,autopay,pay_note,priority").is("owner_id", null).or(`due_date.gte.${monthStart},paid.eq.false,paid_on.gte.${monthStart}`).order("due_date"),
    db.from("bill_shares").select("id,bill_id,member_id,percent,fixed_amount,paid,paid_method,paid_on,confirmed"),
    db.from("bills").select("id", { count: "exact", head: true }).eq("notes", "SAMPLE"),
    db.from("bills").select("id,name,amount,due_date,repeat_kind,repeat_days,website,logo_url,paid,paid_on,next_bill_id,owner_id,show_on_board,full_images,admin_id,pay_url,account_number,autopay,pay_note,priority").eq("owner_id", me.id).or(`due_date.gte.${monthStart},paid.eq.false,paid_on.gte.${monthStart}`).order("due_date"),
    // P30: money people sent toward personal bills (I only see ones to me / on my bills / from me)
    db.from("bill_payments").select("id,bill_id,from_member,to_member,amount,method,sent_on,confirmed,bills(name,owner_id)").gte("sent_on", ago60).order("created_at"),
  ]);
  const helpsByBill = {};
  (helps.data || []).filter((p) => p.from_member !== me.id).forEach((p) => (helpsByBill[p.bill_id] ??= []).push(p));
  const helpLine = (p) => {
    const who = people[p.from_member]?.display_name ?? "Someone";
    const how = p.method === "cashapp" ? "Cash App" : "other way";
    const st = p.confirmed ? `<span style="color:var(--paid)">received ✓</span>`
      : `<span class="soon">says sent</span> <button type="button" class="chip" data-helpok="${p.id}" style="border:0;min-height:30px;margin-left:6px;color:var(--accent)">Confirm ✓</button>`;
    return `<div style="font-size:14px;margin-top:3px"><b style="color:${esc(people[p.from_member]?.color ?? "inherit")}">${esc(who)}</b> ${money(p.amount)} · ${how} · ${esc(fmtDate(p.sent_on))} — ${st}</div>`;
  };
  const byBill = {};
  (shares.data || []).forEach((s) => (byBill[s.bill_id] ??= []).push(s));
  // P46: filter by how important a bill is
  const prOk = (b) => billPrFilter === "all" || (b.priority || "need") === billPrFilter;
  let html = `<div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:4px">${[["all", "All"], ["must", "Must have"], ["need", "Need"], ["want", "Want"]].map(([k, t]) =>
    `<button type="button" class="chip" data-prf="${k}" style="border:0;min-height:32px;${billPrFilter === k ? "background:var(--accent);color:#04121f" : ""}">${t}</button>`).join("")}</div>`;
  // P90: my own bills first; the household bills are tucked into a leather pocket below that opens when tapped
  let hh = canManage() ? `<button class="btn" id="newBill" style="margin:0 0 12px">+ Add a household bill</button>` : "";
  const rows = (bills.data || []).filter(prOk);
  // unpaid bills whose due date has passed (any month) go in their own group at the top
  const pastDue = rows.filter((b) => !b.paid && daysUntil(b.due_date) < 0);
  const current = rows.filter((b) => !pastDue.includes(b));
  // P63: the company's website (or the saved payment page) right in the card's details
  const siteLink = (b) => {
    const url = b.pay_url || (b.website && b.website.includes(".") ? (/^https?:/i.test(b.website) ? b.website : "https://" + b.website) : "");
    if (!url) return "";
    const host = String(b.website || url).replace(/^(https?:\/\/)?(www\.)?/i, "").split("/")[0];
    return `<a class="hlink" href="${esc(url)}" target="_blank" rel="noopener" style="display:inline-block;margin-top:8px">🌐 Open website${host ? ` (${esc(host)})` : ""}</a>`;
  };
  // P69: rubber stamp on each invoice card
  const stamp = (b) => {
    const d = daysUntil(b.due_date);
    // P85: bills paid this month stay on the list with a good-news stamp (also late ones paid this month)
    if (b.paid) return `<span class="stamp paid">${b.paid_on && b.paid_on >= localISO().slice(0, 8) + "01" ? "PAID THIS MONTH" : "PAID"}</span>`;
    if (d < 0) return `<span class="stamp late">LATE</span>`;
    if (b.autopay) return `<span class="stamp auto">AUTOPAY</span>`;
    if (d <= 3) return `<span class="stamp soon">SOON</span>`;
    return "";
  };
  // P46: small cards - one tap shows who's paid, a double tap opens the bill
  const billRow = (b) => {
    const who = (byBill[b.id] || []).map((s) => people[s.member_id]?.display_name).filter(Boolean);
    const d = daysUntil(b.due_date);
    const cls = b.paid ? "paid" : d < 0 ? "late" : d <= 7 ? "soon" : "";
    const paidN = (byBill[b.id] || []).filter((s) => s.paid).length;
    return `<div class="card bcard" data-bc="${b.id}" data-bk="h" style="cursor:pointer;padding:12px 14px">
      <div class="row">${logoTile(b)}
      <div class="grow"><div class="name">${esc(b.name)}${prTag(b)}${stamp(b)}</div>
      <div class="sub ${cls}" style="margin:0">${b.paid ? "Paid ✓" : dueLabel(b.due_date)}${who.length ? ` · ${paidN} of ${who.length} paid` : ""}</div></div>
      <div class="amt">${money(b.amount)}</div></div>
      <div class="bdetail${openCards.has(b.id) ? "" : " hidden"}">
      <div class="sub" style="margin-top:6px">${repeatLabel(b) ? repeatLabel(b) + " · " : ""}${!who.length ? "Not split yet" : "Split: " + esc(who.join(", "))}</div>
      ${canManage() ? receivedLines(b) : ""}
      ${siteLink(b)}
      ${canManage() ? `<div class="sub" style="margin-top:6px">Double-tap to open the bill.</div>` : ""}</div></div>`;
  };
  // P29: the bill administrator sees, per person, whether their share came in (and can confirm it right here)
  const receivedLines = (b) => {
    const list = (byBill[b.id] || []).filter((s) => people[s.member_id]);
    if (!list.length) return "";
    const pay = payeeFor(b);
    return `<div style="margin-top:6px">` + list.map((s) => {
      const p = people[s.member_id];
      const amt = money(shareAmount(b, s, list));
      const self = pay && p.id === pay.id;
      let st;
      if (s.paid && (s.confirmed || self)) st = `<span style="color:var(--paid)">${self ? "your share ✓" : `received ✓ · ${esc(methodLabel(s.paid_method, b))}`}</span>`;
      else if (s.paid) st = `<span class="soon">says paid · ${esc(methodLabel(s.paid_method, b))}</span>
        <button type="button" class="chip" data-recv="${s.id}" style="border:0;min-height:30px;margin-left:6px;color:var(--accent)">Confirm ✓</button>`;
      else st = `<span class="sub" style="margin:0">${self ? "your share · not marked" : "not yet"}</span>`;
      const lk = people[p.linked_with] && list.some((x) => x.member_id === p.linked_with) ? ` <span class="sub" style="margin:0">🔗 ${esc(people[p.linked_with].display_name)}</span>` : "";
      return `<div style="font-size:14px;margin-top:3px"><b style="color:${esc(p.color)}">${esc(p.display_name)}</b>${lk} ${amt} — ${st}</div>`;
    }).join("") + `</div>`;
  };
  // P34: late + current copies of the same bill in one card (total owed, each copy tappable)
  const nameKey = (b) => String(b.name || "").trim().toLowerCase();
  const unpaidBy = {};
  rows.filter((b) => !b.paid).forEach((b) => (unpaidBy[nameKey(b)] ??= []).push(b));
  const multi = Object.values(unpaidBy).filter((g) => g.length > 1);
  const inGroup = new Set(multi.flat().map((b) => b.id));
  const groupRow = (g) => {
    g.sort((a, b) => a.due_date.localeCompare(b.due_date));
    const total = g.reduce((t, b) => t + Number(b.amount || 0), 0);
    const late = daysUntil(g[0].due_date) < 0;
    return `<div class="card bcard" data-bc="${g[0].id}" data-bk="h" style="cursor:pointer;padding:12px 14px"><div class="row">${logoTile(g[0])}<div class="grow"><div class="name">${esc(g[0].name)}${prTag(g[0])}${stamp(g[0])}</div>
      <div class="sub ${late ? "late" : "soon"}" style="margin:0">${g.length} unpaid · oldest ${esc(dueLabel(g[0].due_date))}</div></div>
      <div class="amt">${money(total)}</div></div><div class="bdetail${openCards.has(g[0].id) ? "" : " hidden"}">` +
      g.map((b) => {
        const who = (byBill[b.id] || []).filter((x) => people[x.member_id]);
        return `<div ${canManage() ? `data-edit="${b.id}" style="cursor:pointer;` : `style="`}border-top:1px solid rgba(255,255,255,.08);margin-top:10px;padding-top:8px">
          <div class="row"><div class="grow sub ${daysUntil(b.due_date) < 0 ? "late" : ""}" style="margin:0">${esc(dueLabel(b.due_date))}${who.length ? ` · ${who.filter((x) => x.paid).length} of ${who.length} paid` : ""}</div><b>${money(b.amount)}</b></div>
          ${canManage() ? receivedLines(b) : ""}</div>`;
      }).join("") + siteLink(g[0]) + `</div></div>`;
  };
  const entries = [];
  rows.filter((b) => !inGroup.has(b.id)).forEach((b) => entries.push({ due: b.due_date, late: !b.paid && daysUntil(b.due_date) < 0, html: () => billRow(b) }));
  multi.forEach((g) => { const first = g.reduce((a, b) => (a.due_date < b.due_date ? a : b)); entries.push({ due: first.due_date, late: daysUntil(first.due_date) < 0, html: () => groupRow(g) }); });
  entries.sort((a, b) => a.due.localeCompare(b.due));
  const lateE = entries.filter((e) => e.late), nowE = entries.filter((e) => !e.late);
  if (lateE.length) hh += `<h2 class="late">Past due</h2>` + lateE.map((e) => e.html()).join("") + `<h2>This month &amp; coming up</h2>`;
  hh += nowE.length ? nowE.map((e) => e.html()).join("") : `<div class="card sub">No household bills this month yet.</div>`;
  hh += `<p class="sub center">Tap a bill for details · double-tap to open it.</p>`;

  // ---- my own bills (P11) ----
  const myRows = (mine.data || []).filter(prOk);
  html += `<h2>My bills</h2><button class="btn ghost" id="newMine" style="margin:0 0 12px">+ Add a personal bill</button>`;
  const myCard = (b) => {
    const d = daysUntil(b.due_date);
    const cls = b.paid ? "paid" : d < 0 ? "late" : d <= 7 ? "soon" : "";
    return `<div class="card bcard" data-bc="${b.id}" data-bk="p" style="cursor:pointer;padding:12px 14px">
      <div class="row">${logoTile(b)}
      <div class="grow"><div class="name">${esc(b.name)}${prTag(b)}${stamp(b)}</div>
      <div class="sub ${cls}" style="margin:0">${b.paid ? "Paid ✓" : dueLabel(b.due_date)}${(helpsByBill[b.id] || []).length ? " · payments received" : ""}</div></div>
      <div class="amt">${money(b.amount)}</div></div>
      <div class="bdetail${openCards.has(b.id) ? "" : " hidden"}">
      <div class="sub" style="margin-top:6px">${repeatLabel(b) ? repeatLabel(b) + " · " : ""}${b.show_on_board ? "On the family board" : "🔒 Private — only you see this"}</div>
      ${(helpsByBill[b.id] || []).length ? `<div style="margin-top:6px"><div class="sub" style="margin:0">Payments received</div>${helpsByBill[b.id].map(helpLine).join("")}</div>` : ""}
      ${siteLink(b)}
      <div class="sub" style="margin-top:6px">Double-tap to open the bill.</div></div></div>`;
  };
  // P64: late + current copies of the same personal bill in one card (total owed, each copy tappable), like household bills
  const myUnpaid = {};
  myRows.filter((b) => !b.paid).forEach((b) => (myUnpaid[nameKey(b)] ??= []).push(b));
  const myMulti = Object.values(myUnpaid).filter((g) => g.length > 1);
  const myInGroup = new Set(myMulti.flat().map((b) => b.id));
  const myGroup = (g) => {
    g.sort((a, b) => a.due_date.localeCompare(b.due_date));
    const total = g.reduce((t, b) => t + Number(b.amount || 0), 0);
    const late = daysUntil(g[0].due_date) < 0;
    return `<div class="card bcard" data-bc="${g[0].id}" data-bk="p" style="cursor:pointer;padding:12px 14px"><div class="row">${logoTile(g[0])}<div class="grow"><div class="name">${esc(g[0].name)}${prTag(g[0])}${stamp(g[0])}</div>
      <div class="sub ${late ? "late" : "soon"}" style="margin:0">${g.length} unpaid · oldest ${esc(dueLabel(g[0].due_date))}</div></div>
      <div class="amt">${money(total)}</div></div><div class="bdetail${openCards.has(g[0].id) ? "" : " hidden"}">` +
      g.map((b) => `<div data-pedit="${b.id}" style="cursor:pointer;border-top:1px solid rgba(255,255,255,.08);margin-top:10px;padding-top:8px">
          <div class="row"><div class="grow sub ${daysUntil(b.due_date) < 0 ? "late" : ""}" style="margin:0">${esc(dueLabel(b.due_date))}</div><b>${money(b.amount)}</b></div></div>`).join("") +
      siteLink(g[0]) + `<div class="sub" style="margin-top:6px">Tap one to open it.</div></div></div>`;
  };
  const myEntries = myRows.filter((b) => !myInGroup.has(b.id)).map((b) => ({ due: b.due_date, html: () => myCard(b) }));
  myMulti.forEach((g) => myEntries.push({ due: g.reduce((a, b) => (a.due_date < b.due_date ? a : b)).due_date, html: () => myGroup(g) }));
  myEntries.sort((a, b) => String(a.due).localeCompare(String(b.due)));
  html += myEntries.length ? myEntries.map((e) => e.html()).join("") : `<div class="card sub">No personal bills yet. Add things only you pay (phone, car, card…).</div>`;
  {
    const unpaidH = rows.filter((b) => !b.paid), owedH = unpaidH.reduce((t, b) => t + Number(b.amount || 0), 0);
    // P92: the tops of a few bills peek out of the pocket, side by side (late + soonest first, one per bill name)
    const seenP = new Set(), peekB = [];
    [...unpaidH].sort((a, b) => String(a.due_date).localeCompare(String(b.due_date))).concat(rows.filter((b) => b.paid))
      .forEach((b) => { if (peekB.length < 4 && !seenP.has(nameKey(b))) { seenP.add(nameKey(b)); peekB.push(b); } });
    const peekCol = (b) => { const d = daysUntil(b.due_date); return b.paid ? "#3F6B46" : d < 0 ? "#C62828" : b.autopay ? "#8A8475" : d <= 3 ? "#D08A00" : "#2F5FC4"; };
    const peek = peekB.length ? `<div class="hppeek">${peekB.map((b, i) => `<div class="pk" style="border-top-color:${peekCol(b)};margin-bottom:${[0, 7, 2, 9][i]}px">
        <div class="pkn">${esc(b.name)}</div><div class="pka">${money(b.amount)}</div></div>`).join("")}</div>` : "";
    html += `<details class="hpocket" id="hhPocket" ${billPocketOpen ? "open" : ""}><summary>${peek}<div class="hpfront">
      <div class="row"><div class="grow"><div style="font-weight:700;font-size:17px">Household bills</div>
        <div class="sub" style="margin:0">${rows.length} bill${rows.length === 1 ? "" : "s"}${unpaidH.length ? ` · ${money(owedH)} still to pay` : " · all paid ✓"}${pastDue.length ? ` · <span class="late" style="font-weight:700">${pastDue.length} late</span>` : ""}</div></div>
        <span class="chev">›</span></div>
      <div class="sub hptap">Tap to pull them out</div></div></summary><div class="hpbody">${hh}</div></details>`;
  }
  // P30: help sent to me for someone else's bill (I'm that bill's administrator)
  const toMe = (helps.data || []).filter((p) => p.to_member === me.id && p.bills?.owner_id !== me.id && p.from_member !== me.id);
  if (toMe.length) html += `<h2>Payments sent to you</h2>` + toMe.map((p) =>
    `<div class="card"><div class="name">${esc(people[p.bills?.owner_id]?.display_name ?? "")}${p.bills?.owner_id ? "'s " : ""}${esc(p.bills?.name ?? "bill")}</div>${helpLine(p)}</div>`).join("");

  if (member?.role === "admin" && sample.count) html += `<button class="btn ghost" id="clearSample" style="margin-top:20px">Remove the sample data (${sample.count} sample bills)</button>`;
  $("billsList").innerHTML = html;
  $("hhPocket")?.addEventListener("toggle", (e) => { billPocketOpen = e.target.open; });
  $("newBill")?.addEventListener("click", () => openEditor({}, []));
  $("newMine").addEventListener("click", () => openEditor({ owner_id: me.id, show_on_board: true }, []));
  // P46: one tap = show/hide details, double tap = open the bill
  document.querySelectorAll("[data-bc]").forEach((el) => el.addEventListener("click", (e) => {
    if (e.target.closest("button,a,select,input,[data-edit],[data-pedit],[data-recv],[data-helpok]")) return;
    const id = el.dataset.bc, now = Date.now();
    if (billTap.id === id && now - billTap.t < 350) {
      clearTimeout(billTap.timer);
      billTap = { id: null, t: 0, timer: null };
      if (el.dataset.bk === "p") openEditor(myRows.find((r) => r.id === id), []);
      else if (canManage()) { const b = rows.find((r) => r.id === id); if (b) openEditor(b, byBill[b.id] || []); }
      return;
    }
    clearTimeout(billTap.timer);
    billTap = { id, t: now, timer: setTimeout(() => {
      const d = el.querySelector(".bdetail");
      if (!d) return;
      d.classList.toggle("hidden");
      if (d.classList.contains("hidden")) openCards.delete(id); else openCards.add(id);
    }, 300) };
  }));
  document.querySelectorAll("[data-prf]").forEach((c) => c.addEventListener("click", () => { billPrFilter = c.dataset.prf; loadBills(); }));
  document.querySelectorAll("[data-helpok]").forEach((el) => el.addEventListener("click", async (e) => {
    e.stopPropagation();
    el.disabled = true; el.textContent = "Saving…";
    const { error } = await db.from("bill_payments").update({ confirmed: true }).eq("id", el.dataset.helpok);
    if (error) { el.disabled = false; el.textContent = "Couldn't save — try again"; return; }
    loadBills();
  }));
  document.querySelectorAll("[data-recv]").forEach((el) => el.addEventListener("click", async (e) => {
    e.stopPropagation();
    el.disabled = true; el.textContent = "Saving…";
    const { error } = await db.from("bill_shares").update({ confirmed: true }).eq("id", el.dataset.recv);
    if (error) { el.disabled = false; el.textContent = "Couldn't save — try again"; return; }
    loadBills();
  }));
  document.querySelectorAll("[data-edit]").forEach((el) => el.addEventListener("click", () => {
    const b = rows.find((r) => r.id === el.dataset.edit);
    openEditor(b, byBill[b.id] || []);
  }));
  document.querySelectorAll("[data-pedit]").forEach((el) => el.addEventListener("click", () => {   // P64
    const b = myRows.find((r) => r.id === el.dataset.pedit);
    if (b) openEditor(b, []);
  }));
  $("clearSample")?.addEventListener("click", clearSample);
}

function repeatLabel(b) {
  switch (b.repeat_kind) {
    case "weekly": return "weekly";
    case "biweekly": return "every 2 weeks";
    case "monthly": return "monthly";
    case "days": return `every ${b.repeat_days} days`;
    default: return "";
  }
}

function showRepeatBits() {
  $("bDaysBox").classList.toggle("hidden", $("bRepeat").value !== "days");
  const willMakeNext = $("bRepeat").value !== "none" && $("bPaid").checked && !editing?.paid && !editing?.next_bill_id;
  $("bPaidHint").textContent = willMakeNext ? "Saving will also add the next one to the list." : "";
}
$("bRepeat").addEventListener("change", showRepeatBits);
$("bPaid").addEventListener("change", showRepeatBits);

function familyList() {
  return Object.values(people).filter((p) => p.role !== "display");
}

function openEditor(bill, shares) {
  editing = bill;
  $("billsList").classList.add("hidden");
  $("billEditor").classList.remove("hidden");
  const personal = !!bill.owner_id;
  $("editorTitle").textContent = (bill.id ? "Edit " : "New ") + (personal ? "personal bill" : "household bill");
  $("splitBox").classList.toggle("hidden", personal);
  $("personalBox").classList.toggle("hidden", !personal);
  $("bShow").checked = bill.show_on_board ?? true;
  const defAdmin = bill.admin_id ?? (personal ? me.id : payee()?.id ?? me.id);
  $("bAdmin").innerHTML = familyList().map((p) => `<option value="${p.id}" ${p.id === defAdmin ? "selected" : ""}>${esc(p.display_name)}${p.id === me.id ? " (you)" : ""}</option>`).join("");
  $("bName").value = bill.name ?? "";
  $("bAmount").value = bill.amount ?? "";
  $("bDue").value = bill.due_date ?? localISO(new Date(Date.now() + 14 * 86400000));
  $("bSite").value = bill.website ?? "";
  $("bPayUrl").value = bill.pay_url ?? "";
  $("bAcct").value = bill.account_number ?? "";
  $("bAutopay").value = bill.autopay ? "auto" : "company";
  $("bPriority").value = bill.priority ?? "need";
  $("bPayNote").value = bill.pay_note ?? "";
  logoUrl = bill.logo_url ?? null;
  paintLogo();
  $("logoHint").textContent = "";
  $("logoPicker").classList.add("hidden");
  $("logoResults").innerHTML = "";
  $("logoQuery").value = "";
  drawPages();
  $("bRepeat").value = bill.repeat_kind ?? "monthly";
  $("bDays").value = bill.repeat_days ?? "";
  $("bPaid").checked = !!bill.paid;
  showRepeatBits();
  $("bMethod").value = bill.split_method ?? "equal";
  $("deleteBill").classList.toggle("hidden", !bill.id);
  $("billErr").textContent = "";
  const sh = Object.fromEntries(shares.map((s) => [s.member_id, s]));
  const isNew = !bill.id;
  $("splitPeople").innerHTML = familyList().map((p) => {
    const s = sh[p.id];
    const on = isNew || !!s;
    const val = s ? (s.percent ?? s.fixed_amount ?? "") : "";
    return `<div class="split-row"><input type="checkbox" data-p="${p.id}" ${on ? "checked" : ""} aria-label="${esc(p.display_name)}">
      <span style="color:${esc(p.color)};font-weight:600">${esc(p.display_name)}</span>
      <input type="text" inputmode="decimal" data-v="${p.id}" value="${esc(val)}"></div>`;
  }).join("");
  document.querySelectorAll("#splitPeople input, #bMethod, #bAmount").forEach((el) => el.addEventListener("input", updateSplit));
  updateSplit();
  drawWhoPaid(personal ? [] : shares);
  window.scrollTo(0, 0);
}

// ---------- bill logos (P10): pick an app icon from Apple's App Store search ----------
let logoUrl = null;
function logoTile(b) {
  if (b.logo_url) return `<div class="logo" style="background-image:url('${esc(b.logo_url)}')"></div>`;
  return `<div class="logo">${esc((b.name || "?").slice(0, 1).toUpperCase())}</div>`;
}
function paintLogo() {
  const el = $("bLogo");
  el.style.backgroundImage = logoUrl ? `url('${logoUrl}')` : "";
  el.textContent = logoUrl ? "" : ($("bName").value || "?").slice(0, 1).toUpperCase();
  $("clearLogo").classList.toggle("hidden", !logoUrl);
}
async function searchLogos() {
  const q = $("logoQuery").value.trim();
  if (!q) return;
  $("logoResults").innerHTML = `<div class="sub">Searching…</div>`;
  try {
    const r = await fetch(`https://itunes.apple.com/search?entity=software&country=us&limit=9&term=${encodeURIComponent(q)}`);
    const results = (await r.json()).results || [];
    if (!results.length) return ($("logoResults").innerHTML = `<div class="sub" style="grid-column:1/-1">No apps found. Try a shorter name.</div>`);
    $("logoResults").innerHTML = results.map((a) => {
      const url = String(a.artworkUrl512 || a.artworkUrl100 || "").replace(/\/\d+x\d+bb\.(jpg|png)$/, "/256x256bb.$1");
      return `<button type="button" class="logo-pick" data-logo="${esc(url)}"><img src="${esc(a.artworkUrl100)}" alt="">${esc(a.trackName)}</button>`;
    }).join("");
  } catch {
    $("logoResults").innerHTML = `<div class="sub" style="grid-column:1/-1">Couldn't search right now. Check the internet and try again.</div>`;
  }
}
$("pickLogo").addEventListener("click", () => {
  $("logoPicker").classList.toggle("hidden");
  if (!$("logoQuery").value) $("logoQuery").value = $("bName").value.trim();
  if (!$("logoPicker").classList.contains("hidden") && $("logoQuery").value) searchLogos();
});
$("logoSearch").addEventListener("click", searchLogos);
$("logoQuery").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); searchLogos(); } });
$("logoResults").addEventListener("click", (e) => {
  const b = e.target.closest("[data-logo]");
  if (!b) return;
  logoUrl = b.dataset.logo;
  paintLogo();
  $("logoPicker").classList.add("hidden");
});
$("clearLogo").addEventListener("click", () => { logoUrl = null; paintLogo(); });

// P26: upload your own logo (photo or screenshot) when there's no app logo.
// Squared onto a white 256x256 tile and stored in bill-media with a long-lasting link, so the TVs show it too.
function logoPng(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const S = 256, pad = 16, c = document.createElement("canvas");
      c.width = S; c.height = S;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, S, S);
      const k = Math.min((S - 2 * pad) / img.naturalWidth, (S - 2 * pad) / img.naturalHeight);
      const w = img.naturalWidth * k, h = img.naturalHeight * k;
      ctx.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
      URL.revokeObjectURL(img.src);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't read that image"))), "image/png");
    };
    img.onerror = () => reject(new Error("Couldn't read that image"));
    img.src = URL.createObjectURL(file);
  });
}
const logoFile = Object.assign(document.createElement("input"), { type: "file", accept: "image/*" });
logoFile.style.display = "none";
document.body.appendChild(logoFile);
$("uploadLogo").addEventListener("click", () => logoFile.click());
logoFile.addEventListener("change", async () => {
  const f = logoFile.files?.[0];
  logoFile.value = "";
  if (!f) return;
  const say = (t) => ($("logoHint").textContent = t);
  try {
    say("Uploading logo…");
    const blob = await logoPng(f);
    const folder = editing?.owner_id ? `${editing.owner_id}/logos` : "household/logos";
    const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.png`;
    const up = await db.storage.from("bill-media").upload(path, blob, { contentType: "image/png" });
    if (up.error) throw up.error;
    const { data, error } = await db.storage.from("bill-media").createSignedUrl(path, 315360000); // ~10 years
    if (error || !data?.signedUrl) throw error || new Error("no link");
    logoUrl = data.signedUrl;
    paintLogo();
    $("logoPicker").classList.add("hidden");
    say("Logo ready. Tap Save to keep it.");
  } catch (err) {
    say("Couldn't upload that logo: " + (err?.message || err));
  }
});

// ---------- reminder texts (P17): opens the phone's own Messages app, ready to send ----------
const APP_URL = "https://pauljlinenfelser-prog.github.io/family-board/";
function shareAmount(bill, share, shares) {
  const amt = Number(bill.amount || 0);
  if (bill.split_method === "percent") return (amt * Number(share.percent || 0)) / 100;
  if (bill.split_method === "fixed") return Number(share.fixed_amount || 0);
  return shares.length ? amt / shares.length : amt;
}
function reminderText(personName, billName, amount, due) {
  const pay = payeeFor(editing);
  let t = `Hi ${personName}, reminder from the Family Billboard: your share of ${billName} is ${money(amount)}, ${daysUntil(due) < 0 ? "was due" : "due"} ${fmtDate(due)}.`;
  const link = pay && pay.id === me.id ? cashAppLink(amount, pay) : null;
  if (link) t += ` Pay ${pay.display_name} with Cash App: ${link}`;
  return t + ` ${APP_URL}`;
}
function smsLink(phone, text) { return `sms:${phone}?body=${encodeURIComponent(text)}`; }

// ---------- last reminded + remind everyone (P24) ----------
function agoText(ts) {
  const secs = (Date.now() - new Date(ts).getTime()) / 1000;
  if (secs < 120) return "just now";
  if (secs < 3600) return Math.round(secs / 60) + "m ago";
  if (secs < 86400) return Math.round(secs / 3600) + "h ago";
  return Math.round(secs / 86400) + "d ago";
}
async function fillLastReminded(saved) {
  if (!editing?.id) return;
  const { data } = await db.from("reminder_log").select("member_id,created_at,via").eq("bill_id", editing.id).order("created_at", { ascending: false }).limit(50);
  const last = {};
  for (const r of data || []) last[r.member_id] ??= r;
  for (const s of saved) {
    const el = document.getElementById("rem-" + s.member_id);
    if (el) el.textContent = last[s.member_id] ? `Last reminded ${agoText(last[s.member_id].created_at)}${last[s.member_id].via === "auto" ? " (automatic)" : last[s.member_id].via === "tv" ? " (from the TV)" : ""}` : "";
  }
  const unpaid = saved.filter((s) => !s.paid);
  $("remindAll").classList.toggle("hidden", !unpaid.length || !!editing.paid);
  $("remindAll").textContent = `🔔 Remind everyone who hasn't paid (${unpaid.length})`;
}
$("remindAll").addEventListener("click", async () => {
  if (!editing?.id) return;
  if (!confirm("Send a reminder notification to everyone who hasn't paid this bill?")) return;
  $("remindAll").disabled = true;
  const { data, error } = await db.functions.invoke("notify", { body: { type: "remind_bill", bill_id: editing.id } });
  $("remindAll").disabled = false;
  if (error) return ($("billErr").textContent = "Couldn't send: " + error.message);
  $("billErr").style.color = "var(--paid)";
  $("billErr").textContent = `Reminder sent to ${data?.people ?? 0} ${data?.people === 1 ? "person" : "people"}.`;
  setTimeout(() => { $("billErr").textContent = ""; $("billErr").style.color = ""; }, 4000);
  drawWhoPaid(editingShares || []);
});

// ---------- who has paid their share (P9): the admin can mark each person ----------
let editingShares = null;
function drawWhoPaid(shares) {
  editingShares = shares;
  const saved = shares.filter((s) => s.id && people[s.member_id]);
  $("whoPaidBox").classList.toggle("hidden", !saved.length);
  if (!saved.length) return ($("whoPaid").innerHTML = "");
  const who = payeeFor(editing)?.display_name ?? "admin";
  const opts = [["", "Not paid"], ["to_admin", `Paid ${who}`], ["direct", "Paid the company"], ["cashapp", "Cash App"], ["other", "Other"]];
  $("whoPaid").innerHTML = saved.map((s) => {
    const p = people[s.member_id];
    const cur = s.paid ? s.paid_method ?? "other" : "";
    let note = s.paid && !s.confirmed
      ? `<div class="sub soon" style="grid-column:1/-1">Marked paid by ${esc(p.display_name)} — <a href="#" data-okshare="${s.id}">confirm ✓</a></div>` : "";
    if (!s.paid && p.id !== me.id && editing?.id) {
      note += p.phone
        ? `<div style="grid-column:1/-1"><a class="chip" style="display:inline-block;margin-top:2px;color:var(--accent)" href="${esc(smsLink(p.phone, reminderText(p.display_name, editing.name, shareAmount(editing, s, saved), editing.due_date)))}">💬 Text ${esc(p.display_name)} a reminder</a></div>`
        : `<div class="sub" style="grid-column:1/-1">${esc(p.display_name)} hasn't added a cell number yet (Me tab), so texting is off.</div>`;
      note += `<div style="grid-column:1/-1"><button type="button" class="chip" style="border:0;min-height:30px;color:var(--accent)" data-pushremind="${s.id}">🔔 Send ${esc(p.display_name)} a reminder notification</button></div>`;
    }
    note += `<div class="sub" id="rem-${s.member_id}" style="grid-column:1/-1;margin:0"></div>`;
    return `<div class="split-row" style="grid-template-columns:1fr 170px">
      <span style="color:${esc(p.color)};font-weight:600">${esc(p.display_name)}${s.paid && s.confirmed ? " ✓" : ""}</span>
      <select data-paidshare="${s.id}">${opts.map(([v, t]) => `<option value="${v}" ${v === cur ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>
      ${note}</div>`;
  }).join("");
  const err = (m) => ($("billErr").textContent = m);
  $("whoPaid").querySelectorAll("[data-paidshare]").forEach((sel) => sel.addEventListener("change", async () => {
    const s = saved.find((x) => x.id === sel.dataset.paidshare);
    const fields = sel.value
      ? { paid: true, paid_method: sel.value, paid_on: s.paid_on ?? localISO(), confirmed: true }
      : { paid: false, paid_method: null, paid_on: null, confirmed: false };
    sel.disabled = true;
    const { error } = await db.from("bill_shares").update(fields).eq("id", s.id);
    sel.disabled = false;
    if (error) return err("Couldn't save who paid: " + error.message);
    Object.assign(s, fields);
    drawWhoPaid(shares);
  }));
  $("whoPaid").querySelectorAll("[data-pushremind]").forEach((b) => b.addEventListener("click", async () => {
    const s = saved.find((x) => x.id === b.dataset.pushremind);
    const p = people[s.member_id];
    const amt = shareAmount(editing, s, saved);
    const body = `Your share of ${editing.name} is ${money(amt)}, ${daysUntil(editing.due_date) < 0 ? "was due" : "due"} ${fmtDate(editing.due_date)}.`;
    b.disabled = true;
    const { data, error } = await db.functions.invoke("notify", { body: { type: "remind", to: s.member_id, body, bill_id: editing.id } });
    b.disabled = false;
    if (error) return err("Couldn't send: " + error.message);
    b.textContent = data?.sent ? `✓ Sent to ${p.display_name}` : `${p.display_name} hasn't turned on notifications yet — try a text`;
  }));
  fillLastReminded(saved);
  $("whoPaid").querySelectorAll("[data-okshare]").forEach((a) => a.addEventListener("click", async (e) => {
    e.preventDefault();
    const s = saved.find((x) => x.id === a.dataset.okshare);
    const { error } = await db.from("bill_shares").update({ confirmed: true }).eq("id", s.id);
    if (error) return err("Couldn't confirm: " + error.message);
    s.confirmed = true;
    drawWhoPaid(shares);
  }));
}

function splitRows() {
  return familyList().map((p) => ({
    id: p.id, name: p.display_name,
    on: document.querySelector(`[data-p="${p.id}"]`).checked,
    val: parseFloat(document.querySelector(`[data-v="${p.id}"]`).value) || 0,
  })).filter((r) => r.on);
}

function updateSplit() {
  const method = $("bMethod").value;
  const amount = parseFloat($("bAmount").value) || 0;
  document.querySelectorAll("[data-v]").forEach((el) => {
    el.classList.toggle("hidden", method === "equal");
    el.placeholder = method === "percent" ? "%" : "$";
  });
  const rows = splitRows();
  let txt = "";
  if (!rows.length) txt = "Pick at least one person.";
  else if (method === "equal") txt = rows.map((r) => `${r.name} ${money(amount / rows.length)}`).join(" · ");
  else if (method === "percent") {
    const sum = rows.reduce((t, r) => t + r.val, 0);
    txt = rows.map((r) => `${r.name} ${money((amount * r.val) / 100)}`).join(" · ") + ` — total ${sum}%` + (Math.abs(sum - 100) > 0.01 ? " (should be 100%)" : " ✓");
  } else {
    const sum = rows.reduce((t, r) => t + r.val, 0);
    txt = `Shares add up to ${money(sum)} of ${money(amount)}` + (Math.abs(sum - amount) > 0.009 ? " (should match the bill)" : " ✓");
  }
  $("splitSummary").textContent = txt;
}

$("cancelBill").addEventListener("click", loadBills);

$("saveBill").addEventListener("click", async () => {
  $("billErr").textContent = "";
  const name = $("bName").value.trim();
  const amount = parseFloat(String($("bAmount").value).replace(/[$,]/g, ""));
  const due = $("bDue").value;
  const method = $("bMethod").value;
  const personal = !!editing.owner_id;
  const rows = personal ? [] : splitRows();
  if (!name) return ($("billErr").textContent = "Give the bill a name.");
  if (!(amount >= 0)) return ($("billErr").textContent = "Enter the amount, like 186.00");
  if (!due) return ($("billErr").textContent = "Pick a due date.");
  if (!personal && !rows.length) return ($("billErr").textContent = "Pick at least one person to split with.");
  if (method === "percent" && Math.abs(rows.reduce((t, r) => t + r.val, 0) - 100) > 0.01) return ($("billErr").textContent = "Percents need to add up to 100.");
  if (method === "fixed" && Math.abs(rows.reduce((t, r) => t + r.val, 0) - amount) > 0.009) return ($("billErr").textContent = "Fixed amounts need to add up to the bill amount.");

  let site = $("bSite").value.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  const repeat_kind = $("bRepeat").value;
  const repeat_days = repeat_kind === "days" ? parseInt($("bDays").value, 10) : null;
  if (repeat_kind === "days" && !(repeat_days >= 1 && repeat_days <= 365)) return ($("billErr").textContent = "Enter how many days between bills (1 to 365).");
  const fields = { name, amount, due_date: due, repeat_kind, repeat_days, split_method: method, website: site || null, logo_url: logoUrl, owner_id: null, admin_id: $("bAdmin").value || null,
    pay_url: normUrl($("bPayUrl").value), account_number: $("bAcct").value.trim() || null,
    autopay: $("bAutopay").value === "auto", pay_note: $("bPayNote").value.trim() || null, priority: $("bPriority").value };
  if (personal) Object.assign(fields, { owner_id: me.id, show_on_board: $("bShow").checked, split_method: "equal" });
  let billId = editing.id;
  if (billId) {
    const { error } = await db.from("bills").update(fields).eq("id", billId);
    if (error) return ($("billErr").textContent = "Couldn't save: " + error.message);
  } else {
    const { data, error } = await db.from("bills").insert(fields).select("id").single();
    if (error) return ($("billErr").textContent = "Couldn't save: " + error.message);
    billId = data.id;
  }
  // shares: keep paid status for people who stay on the bill (household bills only)
  if (!personal) {
  const keepIds = rows.map((r) => r.id);
  const { data: existing } = await db.from("bill_shares").select("member_id").eq("bill_id", billId);
  const drop = (existing || []).map((e) => e.member_id).filter((id) => !keepIds.includes(id));
  if (drop.length) await db.from("bill_shares").delete().eq("bill_id", billId).in("member_id", drop);
  const up = rows.map((r) => ({ bill_id: billId, member_id: r.id, percent: method === "percent" ? r.val : null, fixed_amount: method === "fixed" ? r.val : null }));
  const { error: shErr } = await db.from("bill_shares").upsert(up, { onConflict: "bill_id,member_id" });
  if (shErr) return ($("billErr").textContent = "Bill saved, but the split didn't: " + shErr.message);
  }
  // paid is saved last, so a repeating bill's next copy gets the split saved above
  const paid = $("bPaid").checked;
  if (paid !== !!editing.paid) {
    const { error: pErr } = await db.from("bills").update({ paid }).eq("id", billId);
    if (pErr) return ($("billErr").textContent = "Bill saved, but marking it paid didn't: " + pErr.message);
  }
  loadBills();
});

$("deleteBill").addEventListener("click", async () => {
  if (!editing?.id || !confirm(`Delete "${editing.name}"? Everyone's share of it goes too.`)) return;
  const { error } = await db.from("bills").delete().eq("id", editing.id);
  if (error) return ($("billErr").textContent = "Couldn't delete: " + error.message);
  loadBills();
});

async function clearSample() {
  if (!confirm("Remove all the sample bills, notes and events? Your real entries stay.")) return;
  await db.from("bills").delete().eq("notes", "SAMPLE");
  await db.from("notes").delete().like("body", "%(sample)");
  await db.from("events").delete().eq("notes", "SAMPLE");
  loadBills();
}

// ---------- installable app ----------
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
