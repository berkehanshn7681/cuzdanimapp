import {
  Car,
  Coffee,
  Dumbbell,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Laptop,
  Music,
  Package,
  PawPrint,
  Plane,
  Shirt,
  ShoppingBasket,
  Sparkles,
  Utensils,
} from "lucide-react";
import type { CategoryIconKey } from "../types/finance";

const ICON_MAP = {
  Utensils,
  ShoppingBasket,
  Coffee,
  Dumbbell,
  Car,
  Sparkles,
  Shirt,
  HeartPulse,
  Home,
  GraduationCap,
  Laptop,
  Package,
  Plane,
  Gift,
  Music,
  PawPrint,
} as const;

export function CategoryIcon({
  icon,
  className = "w-5 h-5",
  style,
}: {
  icon: CategoryIconKey;
  className?: string;
  style?: React.CSSProperties;
}) {
  const IconComp = ICON_MAP[icon] ?? Package;
  return <IconComp className={className} style={style} aria-hidden="true" />;
}
