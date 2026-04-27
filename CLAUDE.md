# CalSnap - Personal Calorie & Activity Tracker PWA

## Project Context

Personal fat-loss tracking app for Andy (André Wakil). Replaces paid apps like Cal AI with a self-owned PWA. Optimized for speed of logging (this is the #1 reason tracker apps fail - friction kills consistency).

**Primary user goal:** lose fat consistently by maintaining a daily caloric deficit, with enough signal on macros (especially protein) to preserve muscle.

**Success metric for the app itself:** logging a meal takes under 15 seconds for the common case (photo or one-line text).

---

## Stack

- **Frontend:** Next.js 14+ (App Router) as a PWA, deployed on Vercel
- **Styling:** Tailwind CSS + shadcn/ui components
- **PWA:** `next-pwa` with service worker, installable to iOS/Android home screen
- **Backend:** Supabase (Postgres + Auth + Storage for meal photos)
- **AI:** Anthropic API (`claude-sonnet-4-5` for vision + text macro extraction)
- **Charts:** Recharts
- **State:** React Server Components where possible, `zustand` for client-side ephemeral state
- **Auth:** Supabase Auth, email magic link (single user for now, but schema supports multi-user)

---

## Data Model (Supabase / Postgres)

```sql
-- user profile (1:1 with auth.users)
create table profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text,
  sex text check (sex in ('male','female')),
  birthdate date,
  height_cm numeric,
  activity_multiplier numeric default 1.375, -- sedentary 1.2, light 1.375, moderate 1.55, active 1.725
  goal text check (goal in ('lose','maintain','gain')) default 'lose',
  goal_weight_kg numeric,
  goal_target_date date,
  weekly_loss_kg numeric default 0.5, -- default 0.5kg/week
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- daily weight log
create table weight_logs (
  id bigserial primary key,
  user_id uuid references auth.users not null,
  logged_at date not null,
  weight_kg numeric not null,
  note text,
  created_at timestamptz default now(),
  unique (user_id, logged_at)
);

-- food log entries
create table food_logs (
  id bigserial primary key,
  user_id uuid references auth.users not null,
  logged_at timestamptz not null default now(),
  meal_type text check (meal_type in ('breakfast','lunch','dinner','snack')),
  source text check (source in ('photo','text','manual','saved')) not null,
  description text not null,             -- user's original input or "Grilled chicken caesar"
  photo_url text,                        -- supabase storage path if source='photo'
  calories numeric not null,
  protein_g numeric not null default 0,
  carbs_g numeric not null default 0,
  fat_g numeric not null default 0,
  fiber_g numeric default 0,
  ai_confidence text check (ai_confidence in ('high','medium','low')), -- from Claude self-rating
  ai_raw_response jsonb,                 -- full Claude JSON for debugging and re-edits
  edited boolean default false,
  created_at timestamptz default now()
);

-- reusable meals (quick re-log of favorites)
create table saved_meals (
  id bigserial primary key,
  user_id uuid references auth.users not null,
  name text not null,
  calories numeric not null,
  protein_g numeric not null default 0,
  carbs_g numeric not null default 0,
  fat_g numeric not null default 0,
  times_logged int default 0,
  last_used_at timestamptz,
  created_at timestamptz default now()
);

-- activity log
create table activity_logs (
  id bigserial primary key,
  user_id uuid references auth.users not null,
  logged_at date not null,
  activity_type text not null,           -- 'steps','soccer','lifting','run','cycling','walk','custom'
  duration_min int,
  distance_km numeric,
  steps int,
  calories_burned numeric not null,
  intensity text check (intensity in ('low','moderate','high','very_high')),
  note text,
  created_at timestamptz default now()
);

-- quick-log activity templates (user-defined)
create table activity_presets (
  id bigserial primary key,
  user_id uuid references auth.users not null,
  label text not null,                   -- "Soccer game", "Gym push day"
  activity_type text not null,
  default_duration_min int,
  default_intensity text,
  met_value numeric,                     -- metabolic equivalent for auto-calc
  sort_order int default 0,
  created_at timestamptz default now()
);

-- daily rollup view (materialized view refreshed via trigger or cron)
create view daily_summary as
select
  user_id,
  date(logged_at at time zone 'America/Montreal') as day,
  sum(calories) as calories_in,
  sum(protein_g) as protein_g,
  sum(carbs_g) as carbs_g,
  sum(fat_g) as fat_g
from food_logs
group by 1, 2;
```

All tables need RLS policies: `user_id = auth.uid()`.

---

## Core Calculations

### TDEE (Total Daily Energy Expenditure)

Use **Mifflin-St Jeor** for BMR, then multiply by activity factor:

```
BMR (male)   = 10 * weight_kg + 6.25 * height_cm - 5 * age + 5
BMR (female) = 10 * weight_kg + 6.25 * height_cm - 5 * age - 161
TDEE         = BMR * activity_multiplier
```

Activity multipliers:
- Sedentary (desk job, no exercise): 1.2
- Light (1-3 workouts/week): 1.375
- Moderate (3-5 workouts/week): 1.55
- Active (6-7 workouts/week): 1.725
- Very active (2x/day or physical job): 1.9

### Daily Calorie Target

```
deficit_per_day = (weekly_loss_kg * 7700) / 7   // 7700 kcal per kg of fat
target_calories = TDEE - deficit_per_day
```

Floor: never go below `max(1500, BMR * 1.1)` for men, `max(1200, BMR * 1.1)` for women. Warn the user if their target hits the floor (their timeline is too aggressive).

### Macro Targets (for fat loss)

- **Protein:** 2.0 g per kg of current body weight (muscle preservation is the priority in a cut)
- **Fat:** 0.8 g per kg of current body weight (hormonal floor)
- **Carbs:** remaining calories / 4

### Net Calories

```
net_calories = calories_in - calories_burned_from_activity
```

Display three numbers on the dashboard: **In, Out, Net**, plus **Net vs Target** (how far above/below goal).

### Activity Calorie Burn

Use MET-based formula:

```
calories_burned = MET * weight_kg * duration_hours
```

Default MET values (hardcode in a constants file, let user override in presets):

| Activity | MET |
|---|---|
| Walking (casual) | 3.5 |
| Walking (brisk) | 4.5 |
| Running (moderate) | 8.0 |
| Running (fast) | 11.0 |
| Cycling (moderate) | 7.5 |
| Soccer (casual) | 7.0 |
| Soccer (competitive) | 10.0 |
| Lifting (moderate) | 5.0 |
| Lifting (heavy) | 6.0 |
| HIIT | 9.0 |

For **steps**: use `calories_from_steps = steps * 0.04 * (weight_kg / 70)` as an approximation. Only count steps *above* a baseline (say 3000) to avoid double-counting what TDEE already assumes.

### Fat Loss Projection

Given current weight, goal weight, and current 7-day average deficit:

```
weekly_deficit_kcal = sum(target_calories - net_calories over last 7 days) 
                    // note: positive number means user was below target
actual_weekly_loss_kg = weekly_deficit_kcal / 7700
weeks_to_goal = (current_weight - goal_weight) / actual_weekly_loss_kg
projected_date = today + weeks_to_goal
```

If `actual_weekly_loss_kg` is 0 or negative, show "On track to maintain" or "Currently gaining" instead of a date.

---

## Claude AI Prompts

### Text Meal Extraction

**Model:** `claude-sonnet-4-5`
**System prompt:**

```
You are a nutrition analysis assistant. Given a user's plain-language description of what they ate, return strict JSON with estimated calories and macros.

Rules:
- Always return valid JSON, no preamble, no markdown fences.
- If quantities are vague ("some rice"), estimate a typical serving.
- If the description is too vague to estimate (e.g. "food"), set confidence to "low" and make a best guess.
- Round calories to nearest 5, macros to nearest 0.5g.

Output schema:
{
  "items": [
    {"name": "...", "quantity": "...", "calories": 0, "protein_g": 0, "carbs_g": 0, "fat_g": 0, "fiber_g": 0}
  ],
  "total": {"calories": 0, "protein_g": 0, "carbs_g": 0, "fat_g": 0, "fiber_g": 0},
  "confidence": "high|medium|low",
  "notes": "any caveats, e.g. 'assumed 200g cooked rice'"
}
```

### Photo Meal Extraction

Same schema, but prepend an image content block. Add to system prompt:

```
You will receive a photo of food. Identify each visible item and estimate quantities based on plate size, utensils, or other visual references. If the photo is unclear or not food, set confidence to "low" and note it.
```

### Error handling
- Always wrap in try/catch. If JSON.parse fails, retry once with `"Reply with ONLY valid JSON, no other text."` appended.
- Log the full response to `food_logs.ai_raw_response` for debugging.

---

## App Structure (Next.js App Router)

```
app/
  (auth)/
    login/page.tsx
  (app)/
    layout.tsx                  // bottom nav for mobile
    page.tsx                    // Today dashboard (default route)
    log/
      page.tsx                  // Quick log entry (camera/text/saved/manual tabs)
      photo/page.tsx            // Camera capture + AI analysis
      text/page.tsx             // Text input + AI analysis
      manual/page.tsx           // Manual form
    activity/
      page.tsx                  // Activity log + quick-log buttons
    trends/
      page.tsx                  // Daily/Weekly/Monthly charts
    weight/
      page.tsx                  // Weight log + projection
    settings/
      page.tsx                  // Goals, TDEE, presets, saved meals
  api/
    analyze-text/route.ts       // POST { description } -> Claude text call
    analyze-photo/route.ts      // POST multipart -> Claude vision call
    food-log/route.ts           // CRUD
    activity-log/route.ts       // CRUD
    weight-log/route.ts         // CRUD
lib/
  supabase/
    client.ts
    server.ts
  anthropic/
    client.ts
    prompts.ts
  calc/
    tdee.ts
    macros.ts
    activity.ts
    projection.ts
  types.ts
components/
  ui/                           // shadcn components
  MacroRing.tsx                 // circular progress for cal/protein/carbs/fat
  DayCard.tsx
  TrendChart.tsx
  QuickLogButton.tsx
  PhotoCapture.tsx
  MealCard.tsx
```

---

## Screens (in priority order for build)

### 1. Today Dashboard (`/`)

The screen you open 8 times a day. It must answer three questions in under one second:
- How many calories do I have left today?
- Am I hitting protein?
- What's my net vs target?

Layout:
- Big circular ring: calories remaining (target - net)
- Three macro bars under it: protein / carbs / fat with gram counts
- "In / Out / Net" row
- List of today's food logs (tappable to edit)
- FAB button: "+ Log food" (opens bottom sheet with Photo / Text / Saved / Manual tabs)
- Secondary button: "Log activity"

### 2. Food Log Entry

Tabbed bottom sheet:
- **Photo:** open camera, take pic, show loading spinner while calling `/api/analyze-photo`, then an editable review card (user can tweak macros before saving)
- **Text:** textarea, "Analyze" button, same review flow
- **Saved:** search list of `saved_meals`, tap to instantly log with option to adjust servings
- **Manual:** plain form (name, calories, p/c/f)

After any log, show a toast with "Undo" for 5 seconds.

### 3. Activity Log

- Grid of quick-log buttons from `activity_presets` (big, thumb-friendly tiles like "Soccer 1h", "Gym push day", "10k steps")
- Tap a preset -> pre-filled form, confirm
- "+ New activity" for custom
- List of today's activities with calorie burn

### 4. Trends

Three tabs: Day / Week / Month.
- Line chart: net calories vs target over time (green when below target, red when above)
- Line chart: weight over time with trendline
- Bar chart: protein hit rate (days goal was met)
- Summary stats: avg deficit, projected weekly loss, days logged

### 5. Weight + Projection

- Input: today's weight
- Line chart: weight over time with 7-day moving average (noisy daily fluctuations are the #1 reason people quit)
- Projection card: "At your current pace, you'll hit 80kg on June 15, 2026"
- If trend is flat or wrong direction, show "Your pace has slowed - want to adjust your target?" with a link to settings

### 6. Settings

- Profile (name, sex, birthdate, height)
- Current weight (also loggable here)
- Activity multiplier (dropdown with descriptions)
- Goal: target weight, target date OR weekly loss rate (pick one, calculate the other)
- Calculated values (read-only): BMR, TDEE, daily target, macro targets
- Manual override toggle: "Use custom calorie target" if the user wants to ignore the calc
- Saved meals list (edit/delete)
- Activity presets list (edit/delete/reorder)

---

## PWA Requirements

- `manifest.json` with icons (192, 512, maskable)
- Service worker caches app shell + last 7 days of logs for offline view
- iOS: apple-touch-icon, status bar style
- Camera access via `<input type="file" accept="image/*" capture="environment">` (simplest, avoids getUserMedia permissions mess)
- Install prompt banner after 3 visits

---

## Design Direction

Not another generic fitness app. Pick a clear aesthetic and commit:

- **Dark mode first** (opened at night, at restaurants, in the gym)
- **High contrast typography** - a distinctive serif or mono for numbers (calories are the hero, they deserve display-grade type), clean sans for body
- **One accent color** with intentional use (e.g. a warm amber or electric green for "on track", single red for "over")
- **No gradients-on-white purple nonsense.** No stock fitness iconography.
- **Numbers-first layout.** Calories remaining should be the biggest thing on the screen, unapologetically.

Reference the frontend-design skill for the actual build.

---

## Build Order (suggested milestones)

1. **Auth + schema + profile setup** - log in, set goals, see TDEE calculated
2. **Manual food log + dashboard** - prove the core loop works before touching AI
3. **Text AI logging** - one API route, one prompt, test it hard
4. **Photo AI logging** - adds storage + vision call
5. **Activity log + presets + quick-log**
6. **Trends + charts**
7. **Weight log + projection**
8. **Saved meals + personal library**
9. **PWA polish** - offline, install prompts, push notifications for meal reminders (optional)

Ship milestone 2 as a working app before adding AI. Dogfood it for a week. Find the friction, fix it, then add the AI layer.

---

## Non-Goals (v1)

- No social features, no sharing
- No Apple Health / Google Fit sync (maybe v2)
- No barcode scanning (maybe v2)
- No meal planning / recipes
- No water tracking, sleep tracking, or mood
- No coach / chatbot mode

Keep the scope tight. A working minimal tracker you actually use beats a feature-rich one you abandon.

---

## Environment Variables

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SERVICE_ROLE_KEY=   # server-side only
ANTHROPIC_API_KEY=           # server-side only, never expose to client
```

All Anthropic calls go through Next.js API routes. Never call Anthropic from the browser.

---

## Open Questions for Later

- Should the AI get personalization context (user's typical meals, dietary pattern) to improve estimates over time? Worth testing after v1.
- Should activity automatically deduct from TDEE, or stay as a separate "Out" bucket? Current spec keeps them separate (more honest, avoids double-counting if activity multiplier is already set to moderate).
- Monthly review email summarizing the month's trend - worth building once you have 30 days of data.
