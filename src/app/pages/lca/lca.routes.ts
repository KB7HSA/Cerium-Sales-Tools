import { Routes } from '@angular/router';

const title = (page: string) => `${page} | Cerium Sales Tools`;

export const LCA_ROUTES: Routes = [
  { path: '', title: title('LCA Overview'), loadComponent: () => import('./overview/overview.component').then((m) => m.LcaOverviewComponent) },
  { path: 'programs', title: title('LCA Programs'), loadComponent: () => import('./programs/programs.component').then((m) => m.LcaProgramsComponent) },
  { path: 'programs/:id', title: title('LCA Program'), loadComponent: () => import('./programs/program-detail.component').then((m) => m.LcaProgramDetailComponent) },
  { path: 'activities', title: title('LCA Activities'), loadComponent: () => import('./activities/activities.component').then((m) => m.LcaActivitiesComponent) },
  { path: 'board', title: title('LCA Track Board'), loadComponent: () => import('./board/board.component').then((m) => m.LcaBoardComponent) },
  { path: 'track/:slug', title: title('LCA Track'), loadComponent: () => import('./board/track.component').then((m) => m.LcaTrackComponent) },
  { path: 'reports', title: title('LCA Progress Report'), loadComponent: () => import('./reports/reports.component').then((m) => m.LcaReportsComponent) },
  { path: 'playbooks', title: title('LCA Playbooks'), loadComponent: () => import('./playbooks/playbooks.component').then((m) => m.LcaPlaybooksComponent) },
  { path: 'playbooks/new', title: title('Upload Playbook'), loadComponent: () => import('./playbooks/playbook-upload.component').then((m) => m.LcaPlaybookUploadComponent) },
  { path: 'playbooks/:id', title: title('LCA Playbook'), loadComponent: () => import('./playbooks/playbook-detail.component').then((m) => m.LcaPlaybookDetailComponent) },
  { path: 'customer', title: title('LCA Customer Lookup'), loadComponent: () => import('./customer/customer.component').then((m) => m.LcaCustomerComponent) },
  { path: 'consumption', title: title('LCA Over Consumed'), loadComponent: () => import('./consumption/consumption.component').then((m) => m.LcaConsumptionComponent) },
  { path: 'import', title: title('LCA Data Import'), loadComponent: () => import('./import/import.component').then((m) => m.LcaImportComponent) },
];
