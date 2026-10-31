module.exports = {
  "expo": {
    "name": "Little-Lanterns",
    "slug": "Little-Lanterns",
    "version": "1.0.0",
    "orientation": "portrait",
    "icon": "./assets/images/icon.png",
    "scheme": "littlelanterns",
    "userInterfaceStyle": "automatic",
    "newArchEnabled": true,
    "ios": {
      "supportsTablet": true,
      "bundleIdentifier": "com.bigfootbob.LittleLanterns"
    },
    "android": {
      "edgeToEdgeEnabled": true,
      "predictiveBackGestureEnabled": false,
      "package": "com.bigfootbob.LittleLanterns",
      "googleServicesFile": process.env.GOOGLE_SERVICES_JSON || "./google-services.json"
    },
    "web": {
      "output": "static",
      "favicon": "./assets/images/favicon.png"
    },
    "plugins": [
      "expo-router",
      [
        "expo-splash-screen",
        {
          "image": "./assets/images/splash-icon.png",
          "imageWidth": 200,
          "resizeMode": "contain",
          "backgroundColor": "#ffffff",
          "dark": {
            "backgroundColor": "#000000"
          }
        }
      ],
      "expo-localization",
      "@react-native-google-signin/google-signin",
      [
        "expo-build-properties",
        {
          "ios": {
            // Build pods as static frameworks so Google's Swift pods
            // (AppCheckCore, GoogleUtilities, RecaptchaInterop — pulled in by
            // google-signin) can be integrated. Fixes `pod install` failure.
            "useFrameworks": "static"
          }
        }
      ],
      [
        "expo-camera",
        {
          "cameraPermission": "Little Lanterns uses the camera so you can optionally record a video of a seizure episode to share with your healthcare professional.",
          "microphonePermission": "Little Lanterns uses the microphone when recording seizure videos.",
          "recordAudioAndroid": true
        }
      ]
    ],
    "experiments": {
      "typedRoutes": true,
      "reactCompiler": true
    },
    "extra": {
      "router": {},
      "eas": {
        "projectId": "e45baaff-9044-40fa-bc4b-3d54c74f4b74"
      }
    }
  }
}