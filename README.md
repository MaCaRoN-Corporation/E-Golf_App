# E-Golf App

- `Application/` : app mobile Ionic 9 + Angular 22, empaquetée pour Android avec Capacitor.
- `BackEnd/` : API Python (Flask), pour l'instant une seule route `GET /health`.

## Prérequis

- Node.js 24.15+ (ou 26) et npm
- Android Studio (Android SDK 37, JDK 21+) pour l'APK
- Python 3.15+ (ou Docker) pour le back-end

## Application

```sh
cd Application
npm ci
npm start                  # serveur de dev sur http://localhost:4200
npm run build              # build web dans www/
```

### Android

```sh
cd Application
npm run build
npx cap sync android
cd android
./gradlew assembleDebug    # APK : app/build/outputs/apk/debug/
```

Gradle a besoin de `JAVA_HOME` (JDK 21+) et du SDK Android : il le trouve via `ANDROID_HOME`, ou via `android/local.properties` (`sdk.dir=...`), généré par Android Studio et non versionné.

## Back-end

```sh
cd BackEnd
python -m venv .venv
.venv/Scripts/activate     # Windows ; sous Linux/macOS : source .venv/bin/activate
pip install -r requirements.txt
flask run --port 4000      # http://localhost:4000/health
```

Ou avec Docker : `docker compose up --build`.
