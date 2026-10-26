import { Routes } from '@angular/router';
import { DashboardPage } from './pages/dashboard.page';
import { MinerSettingsPage } from './pages/miner-settings.page';
import { AsicPage } from './pages/asic.page';
import { FleetPage } from './pages/fleet.page';
import { HashrelayPage } from './pages/hashrelay.page';
import { HowToReadPage } from './pages/how-to-read.page';
import { BlockSharesPage } from './pages/block-shares.page';

export const routes: Routes = [
  { path: '', component: DashboardPage, title: 'hashes.space' },
  { path: 'asic', component: AsicPage, title: 'Find ASIC · hashes.space' },
  // Find CPUs and Find GPUs are switched off for now (their pages are still in the code): /cpu and /gpu fall through to the home page
  // { path: 'cpu', component: AsicPage, title: 'Find CPUs · hashes.space', data: { kind: 'cpu' } },
  // { path: 'gpu', component: AsicPage, title: 'Find GPUs · hashes.space', data: { kind: 'gpu' } },
  { path: 'fleet', component: FleetPage, title: 'Fleet · hashes.space' },
  { path: 'hashrelay', component: HashrelayPage, title: 'hashrelay · hashes.space' },
  { path: 'settings', component: MinerSettingsPage, title: 'Miner settings · hashes.space' },
  { path: 'how-to-read', component: HowToReadPage, title: 'How to read · hashes.space' },
  { path: 'block/:height', component: BlockSharesPage, title: 'Block shares · hashes.space' },
  { path: 'miners', redirectTo: 'settings' },
  { path: '**', redirectTo: '' },
];
