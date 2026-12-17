import {
  Building2,
  BriefcaseBusiness,
  Store,
  Factory,
  House,
  Car,
  Heart,
  Leaf,
  Coffee,
  Laptop,
  ShoppingBag,
  Landmark,
} from "lucide-react";

export const companyIcons = {
  building: Building2,
  briefcase: BriefcaseBusiness,
  store: Store,
  factory: Factory,
  home: House,
  car: Car,
  heart: Heart,
  leaf: Leaf,
  coffee: Coffee,
  laptop: Laptop,
  "shopping-bag": ShoppingBag,
  landmark: Landmark,
} as const;

export type CompanyIconName = keyof typeof companyIcons;
export const defaultCompanyIcon: CompanyIconName = "building";

export const companyIconLabels: Record<CompanyIconName, string> = {
  building: "Immeuble",
  briefcase: "Mallette",
  store: "Boutique",
  factory: "Usine",
  home: "Maison",
  car: "Automobile",
  heart: "Cœur",
  leaf: "Feuille",
  coffee: "Café",
  laptop: "Ordinateur",
  "shopping-bag": "Sac de magasinage",
  landmark: "Institution financière",
};
