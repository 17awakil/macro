export type Sex = 'male' | 'female'
export type Goal = 'lose' | 'maintain' | 'gain'
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export type LogSource = 'photo' | 'text' | 'manual' | 'saved'
export type AIConfidence = 'high' | 'medium' | 'low'
export type Intensity = 'low' | 'moderate' | 'high' | 'very_high'

export interface Profile {
  id: string
  display_name: string | null
  sex: Sex | null
  birthdate: string | null
  height_cm: number | null
  activity_multiplier: number
  goal: Goal
  goal_weight_kg: number | null
  goal_target_date: string | null
  weekly_loss_kg: number
  ingest_token: string
  created_at: string
  updated_at: string
}

export interface WeightLog {
  id: number
  user_id: string
  logged_at: string
  weight_kg: number
  note: string | null
  created_at: string
}

export interface FoodLog {
  id: number
  user_id: string
  logged_at: string
  meal_type: MealType | null
  source: LogSource
  description: string
  photo_url: string | null
  calories: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g: number | null
  ai_confidence: AIConfidence | null
  ai_raw_response: Record<string, unknown> | null
  edited: boolean
  created_at: string
  // Runtime-only: short-lived signed URL for photo_url (private bucket).
  // Not a DB column — attached server-side when rendering.
  photo_signed_url?: string | null
}

export interface SavedMeal {
  id: number
  user_id: string
  name: string
  calories: number
  protein_g: number
  carbs_g: number
  fat_g: number
  times_logged: number
  last_used_at: string | null
  created_at: string
}

export interface ActivityLog {
  id: number
  user_id: string
  logged_at: string
  activity_type: string
  duration_min: number | null
  distance_km: number | null
  steps: number | null
  /** Flights of stairs climbed (~3 m of rise each), from phone sync. */
  flights: number | null
  calories_burned: number
  intensity: Intensity | null
  note: string | null
  created_at: string
}

export interface ActivityPreset {
  id: number
  user_id: string
  label: string
  activity_type: string
  default_duration_min: number | null
  default_intensity: Intensity | null
  met_value: number | null
  sort_order: number
  created_at: string
}

export interface DailySummary {
  user_id: string
  day: string
  calories_in: number
  protein_g: number
  carbs_g: number
  fat_g: number
}
