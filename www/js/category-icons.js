// Íconos de las categorías (Bootstrap Icons). Cada categoría tiene uno por defecto y se puede cambiar.
// Lógica pura, para poder probarla.

export const DEFAULT_CATEGORY_ICON = {
  "Food & Drinks": "cup-hot",
  "Groceries": "basket",
  "Restaurant, fast-food": "egg-fried",
  "Shopping": "bag",
  "Clothes & Footwear": "handbag",
  "Home, garden": "flower1",
  "Housing": "house-door",
  "Fuel": "fuel-pump",
  "Public transport": "bus-front",
  "Taxi": "taxi-front",
  "Parking": "p-square",
  "Vehicle": "car-front",
  "Vehicle maintenance": "wrench-adjustable",
  "Long distance": "signpost-split",
  "Transportation": "train-front",
  "Subscriptions": "arrow-repeat",
  "Telephony, mobile phone": "telephone",
  "Communication, PC": "pc-display",
  "Software, apps, games": "controller",
  "TV, Streaming": "tv",
  "Electronics, accessories": "headphones",
  "Health care, doctor": "heart-pulse",
  "Health and beauty": "scissors",
  "Active sport, fitness": "bicycle",
  "Hobbies": "palette",
  "Culture, sport events": "ticket-perforated",
  "Life & Entertainment": "film",
  "Life events": "calendar-event",
  "Leisure time": "cup-straw",
  "Holiday, trips, hotels": "airplane",
  "Gifts, joy": "gift",
  "Gifts": "gift",
  "Charity, gifts": "heart",
  "Jewels, accessories": "gem",
  "Stationary, Arts & Crafts": "brush",
  "School": "backpack",
  "Education, development": "mortarboard",
  "Pets, animals": "emoji-smile",
  "Maintenance, repairs": "tools",
  "Financial expenses": "bank",
  "Credit cards": "credit-card",
  "Charges, Fees": "receipt",
  "Taxes": "percent",
  "Wage, invoices": "cash-coin",
  "Refunds (tax, purchase)": "arrow-counterclockwise",
  "Sale": "tag",
  "Income": "graph-up-arrow",
  "Súper": "basket",
  "Gasolina": "fuel-pump",
  "Farmacia": "capsule",
  "Restaurante": "egg-fried",
  "Ropa": "handbag",
  "Servicios": "lightning-charge",
  "Regalo": "gift",
  "Casa": "house-door",
  "Otro": "three-dots"
};

/** Íconos que se pueden elegir para una categoría. */
export const CATEGORY_PICKER = ["cup-hot", "basket", "egg-fried", "bag", "handbag", "flower1", "house-door", "fuel-pump", "bus-front", "taxi-front", "p-square", "car-front", "wrench-adjustable", "signpost-split", "train-front", "arrow-repeat", "telephone", "pc-display", "controller", "tv", "headphones", "heart-pulse", "scissors", "bicycle", "palette", "ticket-perforated", "film", "calendar-event", "cup-straw", "airplane", "gift", "heart", "gem", "brush", "backpack", "mortarboard", "emoji-smile", "tools", "bank", "credit-card", "receipt", "percent", "cash-coin", "arrow-counterclockwise", "tag", "graph-up-arrow", "capsule", "lightning-charge", "three-dots", "wifi", "droplet", "book", "music-note-beamed", "laptop", "camera", "shield-check", "star", "trophy", "lightbulb", "cash-stack", "wallet2", "piggy-bank", "cart", "shop", "phone", "briefcase", "balloon", "umbrella", "globe", "flag", "bell", "key", "people", "person", "moon-stars", "sun", "tree", "cup", "basket2", "hammer", "scooter", "bandaid", "hospital"];

export const FALLBACK_CATEGORY_ICON = 'tag';

/** Ícono (nombre de Bootstrap) de una categoría: el elegido, el de la lista base o uno genérico. */
export function categoryIconName(state, name) {
  const own = state.categoryIcons?.[name];
  if (own && CATEGORY_PICKER.includes(own)) return own;
  return DEFAULT_CATEGORY_ICON[name] || FALLBACK_CATEGORY_ICON;
}
