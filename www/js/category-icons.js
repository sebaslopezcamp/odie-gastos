// Íconos de las categorías (Tabler Icons). Cada categoría tiene uno por defecto y se puede cambiar.
// Lógica pura, para poder probarla.

export const DEFAULT_CATEGORY_ICON = {
  "Food & Drinks": "coffee",
  "Groceries": "basket",
  "Restaurant, fast-food": "egg-fried",
  "Shopping": "shopping-bag",
  "Clothes & Footwear": "hanger",
  "Home, garden": "flower",
  "Housing": "home",
  "Fuel": "gas-station",
  "Public transport": "bus",
  "Taxi": "car",
  "Parking": "parking",
  "Vehicle": "car",
  "Vehicle maintenance": "tool",
  "Long distance": "road-sign",
  "Transportation": "train",
  "Subscriptions": "repeat",
  "Telephony, mobile phone": "phone",
  "Communication, PC": "device-desktop",
  "Software, apps, games": "device-gamepad-2",
  "TV, Streaming": "device-tv",
  "Electronics, accessories": "headphones",
  "Health care, doctor": "heart-rate-monitor",
  "Health and beauty": "scissors",
  "Active sport, fitness": "bike",
  "Hobbies": "palette",
  "Culture, sport events": "ticket",
  "Life & Entertainment": "movie",
  "Life events": "calendar-event",
  "Leisure time": "glass-full",
  "Holiday, trips, hotels": "plane",
  "Gifts, joy": "gift",
  "Gifts": "gift",
  "Charity, gifts": "heart",
  "Jewels, accessories": "diamond",
  "Stationary, Arts & Crafts": "brush",
  "School": "backpack",
  "Education, development": "school",
  "Pets, animals": "paw",
  "Maintenance, repairs": "tools",
  "Financial expenses": "building-bank",
  "Credit cards": "credit-card",
  "Charges, Fees": "receipt",
  "Taxes": "percentage",
  "Wage, invoices": "coins",
  "Refunds (tax, purchase)": "arrow-back-up",
  "Sale": "tag",
  "Income": "trending-up",
  "Súper": "basket",
  "Gasolina": "gas-station",
  "Farmacia": "pill",
  "Restaurante": "egg-fried",
  "Ropa": "hanger",
  "Servicios": "bolt",
  "Regalo": "gift",
  "Casa": "home",
  "Otro": "dots"
};

export const FALLBACK_CATEGORY_ICON = 'tag';

/** Ícono (nombre de Tabler) de una categoría: el elegido, el de la lista base o uno genérico. */
export function categoryIconName(state, name) {
  return state.categoryIcons?.[name] || DEFAULT_CATEGORY_ICON[name] || FALLBACK_CATEGORY_ICON;
}
