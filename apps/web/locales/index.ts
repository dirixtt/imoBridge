import uz from "./uz.json";
import ru from "./ru.json";
import en from "./en.json";
export const translations = { uz, ru, en };
export type Words = typeof uz;
export type Language = keyof typeof translations;
export const languages = { uz: "O‘zbekcha", ru: "Русский", en: "English" };
