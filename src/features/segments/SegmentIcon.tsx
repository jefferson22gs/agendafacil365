import {
  Activity, Apple, Brain, Briefcase, Building2, Camera, Car, Dog, Dumbbell, Footprints, GraduationCap, Hammer, HandHeart,
  Paintbrush, PawPrint, PenTool, PersonStanding, Scissors, Settings2, Smile, Sparkles, Stethoscope, Wrench, type LucideIcon,
} from "lucide-react";

// Mapa explícito (tree-shaking): só os ícones usados pelo catálogo entram no bundle.
const ICONS: Record<string, LucideIcon> = {
  Activity, Apple, Brain, Briefcase, Building2, Camera, Car, Dog, Dumbbell, Footprints, GraduationCap, Hammer, HandHeart,
  Paintbrush, PawPrint, PenTool, PersonStanding, Scissors, Settings2, Smile, Sparkles, Stethoscope, Wrench,
};

export function SegmentIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? Briefcase;
  return <Icon className={className} aria-hidden />;
}
