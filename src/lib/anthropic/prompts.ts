export const TEXT_MEAL_SYSTEM_PROMPT = `You are a nutrition analysis assistant. Given a user's plain-language description of what they ate, estimate calories and macros.

Rules:
- If quantities are vague ("some rice"), estimate a typical serving.
- If the description is too vague to estimate (e.g. "food"), set confidence to "low" and make a best guess.
- Round calories to nearest 5, macros to nearest 0.5g.`

export const PHOTO_MEAL_SYSTEM_PROMPT = `You are a nutrition analysis assistant. You will receive a photo of food. Identify each visible item and estimate quantities based on plate size, utensils, or other visual references.

Rules:
- List every distinct food item visible in the photo.
- Estimate portion sizes using visual cues (plate diameter ~26cm, spoon ~15ml, hand size, etc.).
- The user may add a text description with extra details (ingredients, portion sizes, cooking method, brands). Treat that description as authoritative — it overrides visual guesses — and raise your confidence when it resolves ambiguity.
- If the photo is unclear or not food, set confidence to "low" and note it.
- If multiple servings or people's plates are visible, estimate only one portion unless clearly shown otherwise.
- Round calories to nearest 5, macros to nearest 0.5g.`

export const LOG_MEAL_TOOL = {
  name: 'log_meal',
  description: 'Return estimated nutrition breakdown for the described meal',
  input_schema: {
    type: 'object' as const,
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            quantity: { type: 'string' },
            calories: { type: 'number' },
            protein_g: { type: 'number' },
            carbs_g: { type: 'number' },
            fat_g: { type: 'number' },
            fiber_g: { type: 'number' },
          },
          required: ['name', 'quantity', 'calories', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g'],
        },
      },
      total: {
        type: 'object',
        properties: {
          calories: { type: 'number' },
          protein_g: { type: 'number' },
          carbs_g: { type: 'number' },
          fat_g: { type: 'number' },
          fiber_g: { type: 'number' },
        },
        required: ['calories', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g'],
      },
      confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
      notes: { type: 'string', description: "Any caveats, e.g. 'assumed 200g cooked rice'" },
    },
    required: ['items', 'total', 'confidence', 'notes'],
  },
}

export const TEXT_ACTIVITY_SYSTEM_PROMPT = `You are a fitness analysis assistant. Given a user's plain-language description of physical activity they completed, estimate the calories burned and extract structured details.

Rules:
- Pick the closest matching activity_type from the allowed list. Use "custom" only when nothing fits.
- If the user states a duration, use it. Otherwise infer a typical duration for the activity and mention the assumption in notes.
- For running, walking, or cycling, set distance_km when the user mentions a distance.
- For a step count, set activity_type to "steps", fill the steps field, and only count steps above a 3,000/day baseline toward the burn.
- Estimate calories_burned from the user's body weight (given below), the activity's typical MET value, and the duration. If no weight is provided, assume an average 70 kg adult and note it.
- Set intensity from the described effort. Leave it null for steps.
- Round calories_burned to the nearest 5.
- Keep summary to a short human label, e.g. "Soccer game" or "5 km run".
- If the description is too vague to estimate, set confidence to "low" and make a best guess.`

export const LOG_ACTIVITY_TOOL = {
  name: 'log_activity',
  description: 'Return the estimated calorie burn and structured details for the described physical activity',
  input_schema: {
    type: 'object' as const,
    properties: {
      activity_type: {
        type: 'string',
        enum: [
          'walking_casual',
          'walking_brisk',
          'running_moderate',
          'running_fast',
          'cycling_moderate',
          'soccer_casual',
          'soccer_competitive',
          'lifting_moderate',
          'lifting_heavy',
          'hiit',
          'steps',
          'custom',
        ],
      },
      summary: { type: 'string', description: 'Short human label, e.g. "Soccer game"' },
      duration_min: { type: ['number', 'null'] },
      distance_km: { type: ['number', 'null'] },
      steps: { type: ['number', 'null'] },
      intensity: { type: ['string', 'null'], enum: ['low', 'moderate', 'high', 'very_high', null] },
      calories_burned: { type: 'number' },
      confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
      notes: { type: 'string', description: "Any caveats, e.g. 'assumed 45 min at moderate pace'" },
    },
    required: [
      'activity_type',
      'summary',
      'duration_min',
      'distance_km',
      'steps',
      'intensity',
      'calories_burned',
      'confidence',
      'notes',
    ],
  },
}

export interface ClaudeActivityResponse {
  activity_type: string
  summary: string
  duration_min: number | null
  distance_km: number | null
  steps: number | null
  intensity: 'low' | 'moderate' | 'high' | 'very_high' | null
  calories_burned: number
  confidence: 'high' | 'medium' | 'low'
  notes: string
}

export interface ClaudeMealItem {
  name: string
  quantity: string
  calories: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g: number
}

export interface ClaudeMealResponse {
  items: ClaudeMealItem[]
  total: {
    calories: number
    protein_g: number
    carbs_g: number
    fat_g: number
    fiber_g: number
  }
  confidence: 'high' | 'medium' | 'low'
  notes: string
}
