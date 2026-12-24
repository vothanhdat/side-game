// Writes the body as body3d/body.xml (MJCF, a common robot file format that Nexus can load).
// Run: node body3d/export.mjs
import { writeFile } from 'node:fs/promises';
import { BONES, JOINTS, TOUCH_OK } from './body.js';

const n = (x) => String(+x.toFixed(5));
const v = (a) => a.map(n).join(' ');
const PELVIS = 0.93;            // height of the hip joints when standing
// Starting values for the joint motors, to be tuned in the physics test: full strength at about 30 degrees off target
const stiff = (j) => Math.max(...j.torque) / 0.5;
const damp = (j) => stiff(j) / 15;

function body(i, pad) {
  const b = BONES[i], out = [`${pad}<body name="${b.name}" pos="${b.p < 0 ? `0 0 ${PELVIS}` : v(b.at)}">`];
  if (b.p < 0) out.push(`${pad}  <freejoint name="root"/>`);
  for (const j of JOINTS) if (j.b === i) out.push(`${pad}  <joint name="${j.name}" type="hinge" axis="${v(j.axis)}" range="${j.lim.join(' ')}"/>`);
  b.shapes.forEach((s, k) => out.push(`${pad}  <geom name="${b.name}_${k}" type="capsule" fromto="${v(s.a)} ${v(s.b)}" size="${n(s.r)}" mass="${n(s.m)}"/>`));
  BONES.forEach((c, k) => { if (c.p === i) out.push(body(k, pad + '  ')); });
  return [...out, `${pad}</body>`].join('\n');
}

export const toXml = () => `<!-- Made by body3d/export.mjs from body3d/body.js. Do not edit by hand. -->
<mujoco model="fighter">
  <compiler angle="degree" autolimits="true" inertiafromgeom="true"/>
  <option gravity="0 0 -9.81"/>
  <default>
    <joint damping="0.5" armature="0.01"/>
    <geom friction="0.9"/>
  </default>
  <worldbody>
    <geom name="floor" type="plane" size="20 20 0.1"/>
${body(0, '    ')}
  </worldbody>
  <contact>
${TOUCH_OK.map(([a, b]) => `    <exclude body1="${a}" body2="${b}"/>`).join('\n')}
  </contact>
  <actuator>
${JOINTS.map((j) => `    <position name="${j.name}" joint="${j.name}" kp="${n(stiff(j))}" kv="${n(damp(j))}" ctrlrange="${j.lim.map((d) => n(d * Math.PI / 180)).join(' ')}" forcerange="${-j.torque[1]} ${j.torque[0]}"/>`).join('\n')}
  </actuator>
</mujoco>
`;

if (import.meta.url === `file://${process.argv[1]}`) { await writeFile(new URL('body.xml', import.meta.url), toXml()); console.log('body3d/body.xml written'); }
