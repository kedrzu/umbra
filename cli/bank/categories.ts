/**
 * The spending categories: slug (stored, typed in commands) → label the person reads. Chosen by the assistant from
 * the person's own transactions (D17); add one here when a group of transactions fits none.
 */
export const CATEGORIES = {
    groceries: 'Spożywcze',
    restaurants: 'Restauracje i kawiarnie',
    housing: 'Mieszkanie',
    utilities: 'Media i telefon',
    transport: 'Transport',
    car: 'Samochód',
    health: 'Zdrowie',
    'personal-care': 'Higiena i uroda',
    pets: 'Zwierzęta',
    sport: 'Sport',
    shopping: 'Zakupy',
    home: 'Dom i wyposażenie',
    subscriptions: 'Subskrypcje',
    tech: 'IT i hosting',
    entertainment: 'Rozrywka i kultura',
    travel: 'Podróże',
    education: 'Edukacja i rozwój',
    gifts: 'Prezenty i darowizny',
    family: 'Rodzina',
    friends: 'Rozliczenia ze znajomymi',
    cash: 'Gotówka',
    fees: 'Opłaty bankowe',
    taxes: 'Podatki i urzędy',
    insurance: 'Ubezpieczenia',
    'twelve-steps': 'Warsztaty 12 Kroków',
    business: 'Firma ThinkDeep (przelewy z i do firmy)',
    income: 'Wpływy',
    investments: 'Inwestycje',
    other: 'Inne',
    internal: 'Przesunięcia między kontami',
} as const;

export type Category = keyof typeof CATEGORIES;

export function isCategory(value: string): value is Category {
    return Object.hasOwn(CATEGORIES, value);
}

export function categoryLabel(value: string | null): string {
    return value && isCategory(value) ? CATEGORIES[value] : 'Bez kategorii';
}
