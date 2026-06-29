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
