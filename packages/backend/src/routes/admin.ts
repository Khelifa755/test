import { Hono } from "hono"
import { setCookie, getCookie, deleteCookie } from "hono/cookie"
import { sql } from "@/lib/db"
import { verifyPassword } from "@/lib/password"
import { env } from "@/lib/env"
import {
  ADMIN_SESSION_COOKIE,
  SESSION_COOKIE_OPTIONS,
  issueSession,
  verifySession,
} from "@/lib/admin-session"

export const admin = new Hono()

const escape = (value: unknown): string =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")

const requireAdminSession = (c: { req: { header: (name: string) => string | undefined } }) =>
  verifySession(c.req.header("Cookie")?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${ADMIN_SESSION_COOKIE}=`))
    ?.slice(ADMIN_SESSION_COOKIE.length + 1))

type FormBody = Record<string, string | File>

const readField = (body: FormBody | undefined, key: string): string => {
  if (!body) return ""
  const value = body[key]
  return typeof value === "string" ? value : ""
}

const loginFormHtml = (error: boolean) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>kilo admin</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#0c0a09;color:#fafaf9;display:flex;justify-content:center;align-items:center;height:100vh;margin:0}
form{background:#1c1917;padding:32px;border-radius:8px;border:1px solid #292524;min-width:320px}
h1{font-size:18px;margin:0 0 16px}
label{display:block;margin:12px 0 4px;font-size:13px;color:#a6a09b}
input{width:100%;box-sizing:border-box;background:#0c0a09;border:1px solid #44403b;color:#fafaf9;padding:8px;border-radius:4px}
button{margin-top:16px;width:100%;background:#f9f76f;color:#0c0a09;border:0;padding:10px;border-radius:4px;font-weight:600;cursor:pointer}
.err{color:#ff6467;font-size:13px;margin-bottom:8px}</style>
</head><body>
<form method="POST" action="/admin/login">
<h1>kilo admin</h1>
${error ? '<div class="err">invalid credentials</div>' : ""}
<label>email<input type="email" name="email" required autofocus></label>
<label>password<input type="password" name="password" required></label>
<button type="submit">sign in</button>
</form></body></html>`

const layoutHtml = (title: string, activeTab: string, body: string, error?: string | null) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>kilo admin · ${escape(title)}</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#0c0a09;color:#fafaf9;margin:0;padding:24px}
header{display:flex;align-items:center;justify-content:space-between;margin-bottom:20px}
h1{font-size:20px;margin:0;color:#f9f76f;display:flex;align-items:center;gap:24px}
nav{display:flex;gap:4px}
nav a{color:#a6a09b;text-decoration:none;font-size:14px;padding:6px 12px;border-radius:4px}
nav a.active{background:#292524;color:#fafaf9}
nav a:hover:not(.active){background:#1c1917}
form{display:inline}
button{background:#f9f76f;color:#0c0a09;border:0;padding:6px 12px;border-radius:4px;font-weight:600;cursor:pointer;margin-left:4px}
button.danger{background:#ff6467;color:#0c0a09}
.logout{background:#44403b;color:#fafaf9}
table{width:100%;border-collapse:collapse;background:#1c1917;border:1px solid #292524;border-radius:6px;overflow:hidden;margin-bottom:24px}
th,td{padding:10px 12px;text-align:left;border-bottom:1px solid #292524;font-size:13px}
th{background:#292524;color:#f9f76f;font-weight:600}
tr:last-child td{border-bottom:0}
code{font-family:Menlo,Monaco,Consolas,monospace;font-size:12px;color:#a6a09b}
small{color:#79716b;font-size:11px}
.stats-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;margin-bottom:24px}
.stat-card{background:#1c1917;border:1px solid #292524;padding:16px;border-radius:6px}
.stat-card h3{margin:0 0 8px;font-size:12px;color:#a6a09b;text-transform:uppercase}
.stat-card .val{font-size:24px;font-weight:bold}
.progress-bg{background:#292524;border-radius:4px;height:8px;width:100%;overflow:hidden;margin-top:8px}
.progress-bar{background:#f9f76f;height:100%}
.badge{display:inline-block;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:bold;background:#292524;text-transform:uppercase}
.badge.success{color:#a3e635}
.badge.rejected{color:#ff6467}
h2{font-size:16px;margin:32px 0 16px;border-bottom:1px solid #292524;padding-bottom:8px}
</style></head><body>
<header>
<h1>kilo admin 
<nav>
<a href="/admin" class="${activeTab === 'overview' ? 'active' : ''}">Overview</a>
<a href="/admin/abuse" class="${activeTab === 'abuse' ? 'active' : ''}">Abuse & Anomalies</a>
<a href="/admin/costs" class="${activeTab === 'costs' ? 'active' : ''}">Costs</a>
</nav>
</h1>
<form method="POST" action="/admin/logout">
<button type="submit" class="logout">logout</button>
</form>
</header>
${error ? `<pre style="background:#3a1515;color:#ff6467;padding:12px;border-radius:6px;font-size:12px;overflow:auto;margin-bottom:16px">${escape(error)}</pre>` : ""}
${body}
</body></html>`

admin.get("/", async (c) => {
  const session = requireAdminSession(c)
  if (!session) {
    const hasError = c.req.query("error") === "1"
    return c.html(loginFormHtml(hasError))
  }
  let err = null
  let stats: any = {}
  let topUsers: any[] = []
  
  try {
    const usersRes = await sql`SELECT tier, COUNT(*) as c FROM subscriptions GROUP BY tier`
    const costsRes = await sql`SELECT SUM(total_cost_usd) as spend FROM monthly_usage WHERE date_trunc('month', month) = date_trunc('month', CURRENT_DATE)`
    const reqsRes = await sql`
      SELECT 
        COUNT(*) as total_month,
        SUM(CASE WHEN created_at >= CURRENT_DATE THEN 1 ELSE 0 END) as total_today,
        SUM(CASE WHEN from_cache THEN 1 ELSE 0 END) as cache_hits
      FROM ai_requests WHERE created_at >= date_trunc('month', CURRENT_DATE)
    `
    const topRes = await sql`
      SELECT u.id, u.email, s.tier as active_tier, mu.total_cost_usd, mu.request_count
      FROM users u
      JOIN monthly_usage mu ON mu.user_id = u.id
      LEFT JOIN subscriptions s ON s.user_id = u.id
      WHERE date_trunc('month', mu.month) = date_trunc('month', CURRENT_DATE)
      ORDER BY mu.total_cost_usd DESC LIMIT 50
    `
    
    stats.users = usersRes as any[]
    stats.spend = costsRes[0]?.spend || 0
    stats.reqs = reqsRes[0] || { total_month: 0, total_today: 0, cache_hits: 0 }
    stats.cacheHitRate = stats.reqs.total_month > 0 ? ((stats.reqs.cache_hits / stats.reqs.total_month) * 100).toFixed(1) : "0.0"
    topUsers = topRes as any[]
  } catch(e) {
    err = e instanceof Error ? e.message : String(e)
  }

  const tiersHtml = stats.users?.map((u:any) => `${escape(u.tier)}: ${u.c}`).join(" | ") || "0 users"

  const body = `
  <div class="stats-grid">
    <div class="stat-card"><h3>Users by Tier</h3><div class="val" style="font-size:16px">${tiersHtml}</div></div>
    <div class="stat-card"><h3>Spend this Month</h3><div class="val">$${Number(stats.spend).toFixed(2)}</div></div>
    <div class="stat-card"><h3>Requests (Today / Month)</h3><div class="val">${stats.reqs?.total_today || 0} <small>/ ${stats.reqs?.total_month || 0}</small></div></div>
    <div class="stat-card"><h3>Cache Hit Rate (Month)</h3><div class="val">${stats.cacheHitRate}%</div></div>
  </div>

  <h2>Top 50 Active Users (This Month)</h2>
  <table>
  <thead><tr><th>email</th><th>tier</th><th>month spend</th><th>month requests</th></tr></thead>
  <tbody>
  ${topUsers.length ? topUsers.map(u => `<tr>
    <td><a href="/admin/user/${escape(u.id)}" style="color:#f9f76f"><code>${escape(u.email)}</code></a></td>
    <td>${escape(u.active_tier || 'free')}</td>
    <td>$${Number(u.total_cost_usd).toFixed(4)}</td>
    <td>${u.request_count}</td>
  </tr>`).join("") : '<tr><td colspan="4" style="text-align:center;color:#79716b">No active users this month</td></tr>'}
  </tbody>
  </table>`

  return c.html(layoutHtml("overview", "overview", body, err))
})

admin.get("/user/:id", async (c) => {
  const session = requireAdminSession(c)
  if (!session) return c.redirect("/admin", 303)
  
  const userId = c.req.param("id")
  let err = null
  let user: any = null
  let recentReqs: any[] = []
  let lifetime: any = null

  try {
    const uRes = await sql`
      SELECT u.id, u.email, s.tier, s.status, s.token_budget_monthly,
      (SELECT COALESCE(SUM(total_input_tokens + total_output_tokens + total_cached_tokens), 0) FROM monthly_usage WHERE user_id = u.id AND date_trunc('month', month) = date_trunc('month', CURRENT_DATE)) as month_used
      FROM users u LEFT JOIN subscriptions s ON s.user_id = u.id WHERE u.id = ${userId}
    `
    user = uRes[0]

    const reqsRes = await sql`
      SELECT created_at, model, input_tokens, output_tokens, cached_tokens, cost_usd, status, reject_reason, from_cache
      FROM ai_requests WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT 50
    `
    recentReqs = reqsRes as any[]

    const ltRes = await sql`SELECT COALESCE(SUM(total_cost_usd), 0) as spend, COALESCE(SUM(request_count), 0) as reqs FROM monthly_usage WHERE user_id = ${userId}`
    lifetime = ltRes[0]
  } catch(e) {
    err = e instanceof Error ? e.message : String(e)
  }

  if (!user) return c.html(layoutHtml("user not found", "overview", "<p>User not found</p>", err))

  const used = Number(user.month_used) || 0
  const budget = Number(user.token_budget_monthly) || 1
  const pct = Math.min(100, (used / budget) * 100).toFixed(1)

  const body = `
  <h2>User: <code>${escape(user.email)}</code></h2>
  
  <div class="stats-grid">
    <div class="stat-card">
      <h3>Subscription Status</h3>
      <div class="val">${escape(user.tier)} <span class="badge ${user.status==='active'?'success':'rejected'}">${escape(user.status)}</span></div>
      <div style="margin-top:16px">
        <form method="POST" action="/admin/grant">
          <input type="hidden" name="email" value="${escape(user.email)}">
          <select name="tier" style="background:#0c0a09;color:#fafaf9;border:1px solid #44403b;border-radius:4px;padding:4px;">
            <option value="free" ${user.tier === 'free' ? 'selected' : ''}>free</option>
            <option value="40dt" ${user.tier === '40dt' ? 'selected' : ''}>40dt</option>
            <option value="80dt" ${user.tier === '80dt' ? 'selected' : ''}>80dt</option>
          </select>
          <button type="submit">grant</button>
        </form>
        <form method="POST" action="/admin/revoke" style="margin-left:8px" onsubmit="return confirm('Suspend ${escape(user.email)}?')">
          <input type="hidden" name="user_id" value="${escape(user.id)}">
          <button type="submit" class="danger">suspend</button>
        </form>
      </div>
    </div>
    <div class="stat-card">
      <h3>Monthly Quota</h3>
      <div class="val" style="font-size:16px">${used} / ${budget} tokens</div>
      <div class="progress-bg"><div class="progress-bar" style="width:${pct}%"></div></div>
    </div>
    <div class="stat-card">
      <h3>Lifetime Stats</h3>
      <div class="val" style="font-size:16px">$${Number(lifetime?.spend || 0).toFixed(4)} spend<br/>${lifetime?.reqs || 0} requests</div>
    </div>
  </div>

  <h2>Recent Requests (Last 50)</h2>
  <table>
  <thead><tr><th>time</th><th>model</th><th>status</th><th>tokens (in/out/cache)</th><th>cost</th></tr></thead>
  <tbody>
  ${recentReqs.length ? recentReqs.map(r => `<tr>
    <td><small>${escape(new Date(r.created_at).toLocaleString())}</small></td>
    <td><small>${escape(r.model)}</small></td>
    <td><span class="badge ${r.status==='success'?'success':(r.status==='rejected'?'rejected':'')}">${escape(r.status)}</span> ${r.reject_reason ? `<small>(${escape(r.reject_reason)})</small>` : ''}</td>
    <td>${r.input_tokens} / ${r.output_tokens} / ${r.cached_tokens} ${r.from_cache ? '<span class="badge success">hit</span>' : ''}</td>
    <td>$${Number(r.cost_usd).toFixed(6)}</td>
  </tr>`).join("") : '<tr><td colspan="5" style="text-align:center;color:#79716b">No recent requests</td></tr>'}
  </tbody>
  </table>`

  return c.html(layoutHtml("user details", "overview", body, err))
})

admin.get("/abuse", async (c) => {
  const session = requireAdminSession(c)
  if (!session) return c.redirect("/admin", 303)
  let err = null
  let rlUsers: any[] = []
  let dupUsers: any[] = []
  let multiDevUsers: any[] = []

  try {
    rlUsers = await sql`SELECT a.user_id, u.email, COUNT(*) as rejects FROM ai_requests a JOIN users u ON a.user_id = u.id WHERE status = 'rejected' AND reject_reason = 'rate_limit' AND a.created_at > NOW() - INTERVAL '24 hours' GROUP BY a.user_id, u.email ORDER BY rejects DESC LIMIT 20` as any[]
    dupUsers = await sql`SELECT a.user_id, u.email, COUNT(*) as copies FROM ai_requests a JOIN users u ON a.user_id = u.id WHERE a.created_at > NOW() - INTERVAL '24 hours' GROUP BY a.user_id, u.email, prompt_hash HAVING COUNT(*) > 10 ORDER BY copies DESC LIMIT 20` as any[]
    multiDevUsers = await sql`SELECT a.user_id, u.email, COUNT(DISTINCT ip) as ips, COUNT(DISTINCT device_id) as devices FROM ai_requests a JOIN users u ON a.user_id = u.id WHERE a.created_at > NOW() - INTERVAL '7 days' GROUP BY a.user_id, u.email HAVING COUNT(DISTINCT ip) > 3 OR COUNT(DISTINCT device_id) > 3 ORDER BY ips DESC LIMIT 20` as any[]
  } catch(e) {
    err = e instanceof Error ? e.message : String(e)
  }

  const body = `
  <h2>Rate Limit Offenders (Last 24h)</h2>
  <table>
  <thead><tr><th>email</th><th>reject count</th></tr></thead>
  <tbody>
  ${rlUsers.length ? rlUsers.map(u => `<tr><td><a href="/admin/user/${escape(u.user_id)}" style="color:#f9f76f"><code>${escape(u.email)}</code></a></td><td>${u.rejects}</td></tr>`).join("") : '<tr><td colspan="2" style="text-align:center;color:#79716b">None</td></tr>'}
  </tbody>
  </table>

  <h2>Prompt Spammers (Last 24h) <small style="font-weight:normal;color:#a6a09b">(>10 identical prompts)</small></h2>
  <table>
  <thead><tr><th>email</th><th>duplicate count</th></tr></thead>
  <tbody>
  ${dupUsers.length ? dupUsers.map(u => `<tr><td><a href="/admin/user/${escape(u.user_id)}" style="color:#f9f76f"><code>${escape(u.email)}</code></a></td><td>${u.copies}</td></tr>`).join("") : '<tr><td colspan="2" style="text-align:center;color:#79716b">None</td></tr>'}
  </tbody>
  </table>

  <h2>Multi-Device / IP Sharing (Last 7d) <small style="font-weight:normal;color:#a6a09b">(>3 IPs or Devices)</small></h2>
  <table>
  <thead><tr><th>email</th><th>unique IPs</th><th>unique devices</th></tr></thead>
  <tbody>
  ${multiDevUsers.length ? multiDevUsers.map(u => `<tr><td><a href="/admin/user/${escape(u.user_id)}" style="color:#f9f76f"><code>${escape(u.email)}</code></a></td><td>${u.ips}</td><td>${u.devices}</td></tr>`).join("") : '<tr><td colspan="3" style="text-align:center;color:#79716b">None</td></tr>'}
  </tbody>
  </table>`

  return c.html(layoutHtml("abuse", "abuse", body, err))
})

admin.get("/costs", async (c) => {
  const session = requireAdminSession(c)
  if (!session) return c.redirect("/admin", 303)
  let err = null
  let rows: any[] = []

  try {
    rows = await sql`
      SELECT model, DATE(created_at) as day, SUM(cost_usd) as daily_cost 
      FROM ai_requests 
      WHERE created_at >= NOW() - INTERVAL '30 days' AND status = 'success'
      GROUP BY model, DATE(created_at) 
      ORDER BY day DESC, model
    ` as any[]
  } catch(e) {
    err = e instanceof Error ? e.message : String(e)
  }

  const body = `
  <h2>Cost by Model (Last 30 Days)</h2>
  <table>
  <thead><tr><th>date</th><th>model</th><th>cost (USD)</th></tr></thead>
  <tbody>
  ${rows.length ? rows.map(r => `<tr>
    <td>${escape(new Date(r.day).toLocaleDateString())}</td>
    <td><code>${escape(r.model)}</code></td>
    <td>$${Number(r.daily_cost).toFixed(4)}</td>
  </tr>`).join("") : '<tr><td colspan="3" style="text-align:center;color:#79716b">No cost data</td></tr>'}
  </tbody>
  </table>`

  return c.html(layoutHtml("costs", "costs", body, err))
})

admin.post("/login", async (c) => {
  const body = (await c.req.parseBody().catch(() => ({}))) as FormBody
  const email = readField(body, "email")
  const password = readField(body, "password")
  if (email !== env.ADMIN_EMAIL) {
    return c.redirect("/admin?error=1", 303)
  }
  const ok = await verifyPassword(password, env.ADMIN_PASSWORD_HASH)
  if (!ok) {
    return c.redirect("/admin?error=1", 303)
  }
  const { token, maxAgeSec } = issueSession(email)
  setCookie(c, ADMIN_SESSION_COOKIE, token, {
    ...SESSION_COOKIE_OPTIONS,
    maxAge: maxAgeSec,
  })
  return c.redirect("/admin", 303)
})

admin.post("/grant", async (c) => {
  const session = requireAdminSession(c)
  if (!session) return c.redirect("/admin", 303)
  const body = (await c.req.parseBody().catch(() => ({}))) as FormBody
  const email = readField(body, "email")
  const tier = readField(body, "tier") || "40dt"
  const days = 30
  if (!email) return c.redirect("/admin", 303)
  
  const tokenBudget = tier === "80dt" ? 10_000_000 : 4_000_000

  // We update both users and subscriptions for backward compatibility with the heartbeat route
  const u = await sql`
    UPDATE users SET tier = 'paid', grace_until = now() + (${days}::int * interval '1 day')
    WHERE email = ${email}
    RETURNING id
  `
  if (u.length > 0) {
    await sql`
      INSERT INTO subscriptions (user_id, tier, status, token_budget_monthly)
      VALUES (${u[0].id}, ${tier}, 'active', ${tokenBudget})
      ON CONFLICT (user_id) DO UPDATE SET
        tier = EXCLUDED.tier,
        status = 'active',
        token_budget_monthly = EXCLUDED.token_budget_monthly
    `
  }

  await sql`
    INSERT INTO admin_grants (user_email, granted_days) VALUES (${email}, ${days})
  `
  return c.redirect("/admin", 303)
})

admin.post("/revoke", async (c) => {
  const session = requireAdminSession(c)
  if (!session) return c.redirect("/admin", 303)
  const body = (await c.req.parseBody().catch(() => ({}))) as FormBody
  const user_id = readField(body, "user_id")
  if (!user_id) return c.redirect("/admin", 303)
  await sql`
    INSERT INTO revocations (user_id, reason) VALUES (${user_id}, 'admin_revoke')
  `
  await sql`
    UPDATE subscriptions SET status = 'suspended' WHERE user_id = ${user_id}
  `
  return c.redirect("/admin", 303)
})

admin.post("/logout", async (c) => {
  deleteCookie(c, ADMIN_SESSION_COOKIE, { path: "/admin" })
  return c.redirect("/admin", 303)
})
