// The survey drone, drawn small: a dark body and arms with a light edge, four rotors whose blur follows thrust, and a
// warm gold nav light that blinks against the blue scene. Original design. World units (1 unit = 10 m of flight).
import * as THREE from "three";

const GOLD = new THREE.Color("#ffd27a"), CORAL = new THREE.Color("#ff6b57"), EDGE = new THREE.Color("#8fd3ff");

function glowTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.25, "rgba(255,255,255,0.55)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createDrone(scene) {
  const group = new THREE.Group(), tilt = new THREE.Group();
  group.add(tilt);
  const dark = new THREE.MeshBasicMaterial({ color: 0x1a2b45 });
  const line = new THREE.LineBasicMaterial({ color: EDGE, transparent: true, opacity: 0.95 });
  const add = (geo, mat = dark, withEdge = true) => {
    const m = new THREE.Mesh(geo, mat); tilt.add(m);
    if (withEdge) { const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), line); m.add(e); }
    return m;
  };
  // body: a low hull with a sensor pod under the nose
  add(new THREE.BoxGeometry(0.05, 0.014, 0.07));
  const pod = add(new THREE.CylinderGeometry(0.009, 0.009, 0.012, 12)); pod.position.set(0, -0.012, -0.022);
  // arms in an X and the rotors at their tips
  const rotors = [];
  const bladeMat = new THREE.MeshBasicMaterial({ color: EDGE, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false });
  const discMat = new THREE.MeshBasicMaterial({ color: EDGE, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false });
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const arm = add(new THREE.BoxGeometry(0.006, 0.005, 0.075));
    arm.position.set(sx * 0.024, 0.002, sz * 0.024); arm.rotation.y = Math.atan2(sx, sz);
    const hub = new THREE.Group(); hub.position.set(sx * 0.05, 0.008, sz * 0.05); tilt.add(hub);
    const blade = new THREE.Mesh(new THREE.PlaneGeometry(0.056, 0.005), bladeMat); blade.rotation.x = -Math.PI / 2; hub.add(blade);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.03, 24), discMat.clone()); disc.rotation.x = -Math.PI / 2; hub.add(disc);
    rotors.push({ hub, disc, dir: sx * sz });
  }
  // lights: gold nav light on top, a small coral one at the tail
  const tex = glowTexture();
  const nav = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: GOLD, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  nav.scale.setScalar(0.05); nav.position.set(0, 0.012, -0.03); tilt.add(nav);
  const tail = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: CORAL, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  tail.scale.setScalar(0.03); tail.position.set(0, 0.006, 0.036); tilt.add(tail);
  // contact shadow on the terrain
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.06, 24),
    new THREE.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; scene.add(shadow);
  group.scale.setScalar(2);
  scene.add(group);
  let spin = 0, blink = 0;

  return {
    group,
    // pos in world units, attitude in rad, thrust 0..1, ground: terrain height (world) under the craft
    update(dt, pos, att, thrust, ground, visible) {
      group.visible = shadow.visible = visible;
      if (!visible) return;
      group.position.copy(pos);
      group.rotation.set(0, att.yaw, 0);
      tilt.rotation.set(-att.pitch, 0, -att.roll, "YXZ");
      spin += dt * (30 + 90 * thrust);
      for (const r of rotors) { r.hub.rotation.y = spin * r.dir; r.disc.material.opacity = 0.05 + 0.18 * thrust; }
      blink += dt;
      const on = (blink % 1.4) < 0.12 || ((blink % 1.4) > 0.24 && (blink % 1.4) < 0.34);
      nav.material.opacity = on ? 1 : 0.35;
      tail.material.opacity = 0.55 + 0.25 * Math.sin(blink * 3);
      const h = Math.max(0, pos.y - ground);
      shadow.position.set(pos.x, ground + 0.004, pos.z);
      shadow.material.opacity = 0.5 * Math.max(0, 1 - h / 0.9);
      shadow.scale.setScalar(1 + h * 0.8);
    },
  };
}
