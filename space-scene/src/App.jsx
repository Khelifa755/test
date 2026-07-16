import { useState } from "react";
import Scene from "./Scene.jsx";

export default function App() {
  const [speed, setSpeed] = useState(1);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <Scene speed={speed} />

      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          padding: "20px 24px",
          color: "#e8ecf5",
          pointerEvents: "none",
        }}
      >
        <h1 style={{ fontSize: "28px", fontWeight: 600, letterSpacing: "0.5px" }}>
          Space Scene
        </h1>
        <p style={{ marginTop: "6px", fontSize: "14px", opacity: 0.7 }}>
          Drag to rotate &middot; scroll to zoom
        </p>

        <div style={{ marginTop: "20px", pointerEvents: "auto", width: "240px" }}>
          <label
            htmlFor="speed"
            style={{ display: "block", fontSize: "13px", marginBottom: "8px" }}
          >
            Orbit speed: {speed.toFixed(1)}x
          </label>
          <input
            id="speed"
            type="range"
            min="0"
            max="5"
            step="0.1"
            value={speed}
            onChange={(e) => setSpeed(parseFloat(e.target.value))}
            style={{ width: "100%" }}
          />
        </div>
      </div>
    </div>
  );
}
