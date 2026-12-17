import { Component, signal } from '@angular/core';

import { GolfComponent } from './golf/golf.component';
import { SplashComponent } from './splash/splash.component';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  imports: [GolfComponent, SplashComponent],
})
export class AppComponent {
  protected readonly showSplash = signal(true);
}
