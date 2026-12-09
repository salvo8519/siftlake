import type { ActiveSection } from '../../types/collector';

export interface OnboardingWizardModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (section: ActiveSection) => void;
  onCompleted?: () => void;
}
