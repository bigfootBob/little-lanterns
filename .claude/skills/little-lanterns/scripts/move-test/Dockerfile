# Firebase emulators, so testing needs neither Java nor the Firebase CLI on this computer.
FROM node:22-trixie-slim
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends openjdk-21-jre-headless ca-certificates >/dev/null && rm -rf /var/lib/apt/lists/*
RUN npm i -g --no-audit --no-fund firebase-tools@14 >/dev/null 2>&1 && firebase setup:emulators:firestore >/dev/null && chmod -R a+rX /root
