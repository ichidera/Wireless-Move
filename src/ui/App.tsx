import { useAppState } from '../app/store';
import { DeviceSection } from './components/DeviceSection';
import { DropTray } from './components/DropTray';
import { Footer } from './components/Footer';
import { Hero } from './components/Hero';
import { Masthead } from './components/Masthead';
import { Toasts } from './components/Toasts';
import { TransferSection } from './components/TransferSection';
import { HistoryModal } from './modals/HistoryModal';
import { HowModal } from './modals/HowModal';
import { OfflineModal } from './modals/OfflineModal';
import { RoomModal } from './modals/RoomModal';
import { SettingsModal } from './modals/SettingsModal';

export function App() {
  const modal = useAppState((state) => state.modal);

  return (
    <div class="site">
      <a class="skip-link" href="#main">
        Skip to the tray
      </a>
      <Masthead />
      <main class="site__main" id="main">
        <Hero />
        <DeviceSection />
        <DropTray />
        <TransferSection />
      </main>
      <Footer />
      <Toasts />
      {modal === 'room' && <RoomModal />}
      {modal === 'settings' && <SettingsModal />}
      {modal === 'offline' && <OfflineModal />}
      {modal === 'how' && <HowModal />}
      {modal === 'history' && <HistoryModal />}
    </div>
  );
}
