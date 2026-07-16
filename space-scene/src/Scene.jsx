import { useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";

const COLORS = [
  "#ff5e5e",
  "#ffb45e",
  "#fff05e",
  "#7cff5e",
  "#5effd0",
  "#5ea8ff",
  "#9b5eff",
  "#ff5ee0",
];

const ORBIT_RADIUS = 3.2;

function Planet() {
  const ref = useRef();
  useFrame((_, delta) => {
    ref.current.rotation.y += delta * 0.3;
  });

  return (
    <group>
      <mesh ref={ref}>
        <icosahedronGeometry args={[1.4, 1]} />
        <meshStandardMaterial color="#3b6ea5" flatShading />
      </mesh>
      <mesh>
        <icosahedronGeometry args={[1.42, 1]} />
        <meshBasicMaterial color="#9fd0ff" wireframe />
      </mesh>
    </group>
  );
}

function Satellites({ speed }) {
  const group = useRef();

  useFrame((_, delta) => {
    group.current.rotation.y += delta * 0.5 * speed;
  });

  return (
    <group ref={group}>
      {COLORS.map((color, i) => {
        const angle = (i / COLORS.length) * Math.PI * 2;
        return (
          <mesh
            key={i}
            position={[Math.cos(angle) * ORBIT_RADIUS, 0, Math.sin(angle) * ORBIT_RADIUS]}
          >
            <sphereGeometry args={[0.32, 16, 16]} />
            <meshStandardMaterial color={color} flatShading />
          </mesh>
        );
      })}
    </group>
  );
}

export default function Scene({ speed }) {
  return (
    <Canvas camera={{ position: [0, 4, 8], fov: 50 }}>
      <ambientLight intensity={0.4} />
      <pointLight position={[6, 6, 6]} intensity={1.5} />
      <Planet />
      <Satellites speed={speed} />
      <OrbitControls enablePan={false} />
    </Canvas>
  );
}
