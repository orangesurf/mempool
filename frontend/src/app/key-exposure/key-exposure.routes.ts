import { Routes } from '@angular/router';
import { MasterPageComponent } from '@components/master-page/master-page.component';
import { KeyExposureComponent } from './key-exposure.component';

export const KEY_EXPOSURE_ROUTES: Routes = [{
  path: '',
  component: MasterPageComponent,
  children: [{ path: '', pathMatch: 'full', component: KeyExposureComponent }],
}];
