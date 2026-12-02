# Fitness Tracker — iPhone Offline App (PWA)

Installable directly on your iPhone from **Windows** (no Mac, no Xcode, no 7-day expiry).

## Easy Install on iPhone (2 Ways)

### Method A: Free HTTPS (Best — 100% Offline in Airplane Mode via Service Worker)
1. Go to `https://app.netlify.com/drop` on your Windows browser and drag-and-drop the **`FitnessTracker-iOS-PWA`** folder.
2. Open the generated `https://...netlify.app` link in **iPhone Safari** -> tap **Share** -> **"Add to Home Screen"** -> **Add**.
3. Open **Fitness Tracker** once while online so the Service Worker caches all files. After that, it works **100% offline** at the gym with zero internet!

### Method B: Local Wi-Fi Server (`start-iphone-server.bat`)
1. Make sure your Windows PC and iPhone are on the **same Wi-Fi network**.
2. Double-click **`start-iphone-server.bat`** inside `FitnessTracker-iOS-PWA`.
3. On your iPhone, open **Safari** and visit the `http://<your-pc-ip>:8080` link shown -> tap **Share** -> **"Add to Home Screen"** -> **Add**.
*(Note: iOS Safari only activates Service Worker offline file caching over `https://`; over plain local `http://`, your workout data still saves in `localStorage`, while Method A gives full offline file caching too.)*
