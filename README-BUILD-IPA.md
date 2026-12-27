# Build a Real Installable `.IPA` for iPhone 6 (iOS 12.5.8)

A genuine `.ipa` must be compiled into an **ARM64 Mach-O binary** using Apple Xcode on macOS — it cannot be compiled inside a Linux web browser sandbox.
This kit gives you a complete **iOS 12.0+ UIKit `WKWebView` project** plus a **free GitHub Actions workflow** that compiles a **real `.ipa` in the cloud (no Mac required)**.

## Option A: Build with GitHub Actions (No Mac Needed)
1. Create a free repository on GitHub (e.g. `iFileExplorer-iOS`).
2. Extract `iFileExplorer-iOS12-IPA-Build-Kit.zip` and upload all files (including `.github/workflows/build-ipa.yml`).
3. Open the **Actions** tab on GitHub and run **Build iOS 12.5.8 IPA**.
4. When finished, download **iFileExplorer-iOS12-IPA** (`iFileExplorer-iOS12.ipa`).

## Option B: Build Locally on a Mac
1. Install XcodeGen: `brew install xcodegen`
2. Run `xcodegen generate` in the extracted folder.
3. Open `iFileExplorer.xcodeproj` in Xcode, pick your Apple ID under Signing & Capabilities, select your iPhone 6, and click Run (or Product → Archive → Export).

## Install the `.IPA` on iPhone 6 from Windows 11
1. Download **Sideloadly** (free) on Windows 11 and install Apple iTunes/iCloud non-Store drivers.
2. Plug in your iPhone 6 via USB and tap **Trust**.
3. Drag `iFileExplorer-iOS12.ipa` into Sideloadly, enter your Apple ID, and click **Start**.
4. On iPhone 6: open **Settings → General → Device Management**, trust your developer profile, and launch **iFile Explorer**.