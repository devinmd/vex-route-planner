import type { LucideIcon } from 'lucide-react';

export interface Point {
  x: number;
  y: number;
  fieldX: number;
  fieldY: number;
  id: number;
  theta: number; // heading in degrees: 0=up, 90=right, 180=down, 270=left
  timeout: number; // in milliseconds, default 1000
  speed: number; // 1-127 percentage of configured max speed, default 127
  forwards: boolean; // true=forwards, false=backwards
}

export interface CodeLine {
  key: string | null; // generated lines are keyed by point ("<id>:turn"); lines the user added have no key
  text: string;
  gen: string; // what the generator last produced for this line, to tell if the user edited it
}

export interface Auton {
  id: string;
  name: string;
  points: Point[];
  nextId: number;
  rotation: number; // field view rotation in degrees: 0, 90, 180 or 270
  code?: CodeLine[]; // user-edited code; absent while the code is purely generated
}

export interface NumberInputProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
}

export interface IconButtonProps {
  onClick: () => void;
  icon: LucideIcon;
  text: string;
  isActive?: boolean;
  activeIcon?: LucideIcon;
  size?: number;
}

export interface SelectInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}

export interface CheckboxProps {
  label: string;
  checked: boolean;
  icon?: LucideIcon;
  onChange: (checked: boolean) => void; 
}
