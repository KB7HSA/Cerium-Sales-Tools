import { ApplicationConfig, APP_INITIALIZER, provideZoneChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptorsFromDi, HTTP_INTERCEPTORS } from '@angular/common/http';
import { 
  MSAL_INSTANCE, 
  MSAL_GUARD_CONFIG, 
  MSAL_INTERCEPTOR_CONFIG,
  MsalService,
  MsalGuard,
  MsalBroadcastService,
  MsalInterceptor
} from '@azure/msal-angular';
import { 
  MSALInstanceFactory, 
  MSALGuardConfigFactory, 
  MSALInterceptorConfigFactory 
} from './shared/config/msal.config';
import { BackendAuthInterceptor } from './shared/interceptors/backend-auth.interceptor';
import { firstValueFrom } from 'rxjs';

import { routes } from './app.routes';

/**
 * MSAL must be initialized before guards/interceptors use the instance.
 *
 * MsalBroadcastService.inProgress$ starts at InteractionStatus.Startup and
 * only moves to None on HANDLE_REDIRECT_END / LOGOUT_END / token events —
 * INITIALIZE_END does not clear it. Since handleRedirectObservable() runs
 * only on /auth-callback, a normal page load would otherwise leave inProgress$
 * stuck at Startup and msAuthGuard (which waits for None) would never resolve,
 * leaving guarded routes blank. Injecting MsalBroadcastService here also
 * ensures it is constructed (and listening) before MSAL emits any events.
 */
function initializeMsal(msalService: MsalService, msalBroadcastService: MsalBroadcastService) {
  return async () => {
    await firstValueFrom(msalService.initialize());
    msalBroadcastService.resetInProgressEvent();
  };
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }), 
    provideRouter(routes),
    provideHttpClient(withInterceptorsFromDi()),
    {
      provide: APP_INITIALIZER,
      useFactory: initializeMsal,
      deps: [MsalService, MsalBroadcastService],
      multi: true,
    },
    {
      provide: MSAL_INSTANCE,
      useFactory: MSALInstanceFactory
    },
    {
      provide: MSAL_GUARD_CONFIG,
      useFactory: MSALGuardConfigFactory
    },
    {
      provide: MSAL_INTERCEPTOR_CONFIG,
      useFactory: MSALInterceptorConfigFactory
    },
    {
      provide: HTTP_INTERCEPTORS,
      useClass: MsalInterceptor,
      multi: true
    },
    {
      provide: HTTP_INTERCEPTORS,
      useClass: BackendAuthInterceptor,
      multi: true
    },
    MsalService,
    MsalGuard,
    MsalBroadcastService
  ]
};
