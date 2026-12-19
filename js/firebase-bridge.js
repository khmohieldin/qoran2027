// Firebase Cloud Bridge for Ratl wa Irtqa (GitHub Pages Static Mode) — qoran2027-696fe
(function initFirebaseBridge() {
  if (typeof firebase === 'undefined') return;
  const firebaseConfig = {
    apiKey: "AIzaSyDG5ps9yt8MnhfTO0xtgUc_NPfPv3rx2BQ",
    authDomain: "qoran2027-696fe.firebaseapp.com",
    projectId: "qoran2027-696fe",
    storageBucket: "qoran2027-696fe.firebasestorage.app",
    messagingSenderId: "501641575568",
    appId: "1:501641575568:web:89b6000cde01bc4badec15",
    measurementId: "G-F250BGBVXG"
  };

  if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
  }

  const db = firebase.firestore ? firebase.firestore() : null;
  const storage = firebase.storage ? firebase.storage() : null;
  window.QAN_FIREBASE = { app: firebase.app(), db, storage };
})();
