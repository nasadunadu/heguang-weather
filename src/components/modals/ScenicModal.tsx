import type { CityLocation, WeatherBundle } from '../../types/weather';
import { ModalSheet } from '../common/ModalSheet';
import { ScenicView } from '../scenic/ScenicView';

interface ScenicModalProps {
  open: boolean;
  bundle: WeatherBundle;
  loading: boolean;
  onRefresh: () => void;
  onQuickAddCity: (city: CityLocation) => void;
  onClose: () => void;
}

export function ScenicModal({
  open,
  bundle,
  loading,
  onRefresh,
  onQuickAddCity,
  onClose,
}: ScenicModalProps) {
  return (
    <ModalSheet
      open={open}
      title="观景志 · 朝晚霞与潮汐"
      subtitle={`${bundle.location.name} · 朝霞晚霞与沿海赶海预报`}
      onClose={onClose}
    >
      {open && (
        <ScenicView
          embedded
          bundle={bundle}
          canGoBack={false}
          loading={loading}
          onBack={onClose}
          onOpenCities={onClose}
          onOpenSettings={onClose}
          onRefresh={onRefresh}
          onQuickAddCity={onQuickAddCity}
        />
      )}
    </ModalSheet>
  );
}
