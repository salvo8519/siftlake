import type { LayoutDashboard } from 'lucide-react';
import type { ActiveSection } from '../../../types/collector';

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (section: ActiveSection) => void;
  onRunAllPipelines: () => void;
}

export interface CommandItem {
  id: string;
  group: 'nav' | 'action' | 'source';
  label: string;
  subtitle?: string;
  keywords: string;
  icon: typeof LayoutDashboard;
  onSelect: () => void;
}
