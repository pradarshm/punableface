/**
 * Corner image & sound manifest for "The Most Punchable Face".
 *
 * Left corner (Blue) — Bawaseer: 3 rotating images + punch sound.
 * Right corner (Red) — Bimbo Mardana J: 3 rotating images + punch sound.
 * Each refresh picks a random image per corner without repeating the previous one.
 */
window.FACE_ASSETS = {
  leftFaces: [
    { src: "assets/bawaseer-1.jpg", label: "Bawaseer" },
    { src: "assets/bawaseer-2.jpg", label: "Bawaseer" },
    { src: "assets/bawaseer-4.jpg", label: "Bawaseer" },
  ],
  leftPunchSound: "assets/bawaseer-punch.mp3",
  rightFaces: [
    { src: "assets/right-1.jpg", label: "Bimbo Mardana J" },
    { src: "assets/right-2.jpg", label: "Bimbo Mardana J" },
    { src: "assets/right-3.jpg", label: "Bimbo Mardana J" },
  ],
  rightPunchSound: "assets/right-punch.mp3",
  rightFace: null,
};
