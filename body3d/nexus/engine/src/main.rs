//! The 3D body in physics, first on the CPU (Rapier). NOT COMPILED YET: written while the Mac was on battery.
//!   engine drop            free fall: gravity and joints
//!   engine cpu <n> <secs>  speed with n bodies spread over all cores
use rapier3d::prelude::*;
use rapier3d_mjcf::{MjcfLoaderOptions, MjcfMultibodyOptions, MjcfRobot};
use std::time::Instant;

pub const STEP: f32 = 1.0 / 240.0;
pub const HIP: f32 = 0.93;

pub struct Fighter {
    pub root: RigidBodyHandle,
    /// every bone's body, in the order of body.xml, with its name
    pub bones: Vec<(String, RigidBodyHandle)>,
}

pub fn load() -> MjcfRobot {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../body.xml");
    let options = MjcfLoaderOptions { skip_plane_geoms: true, collider_blueprint: ColliderBuilder::default().density(0.0), ..Default::default() };
    MjcfRobot::from_file(path, options).expect("body.xml").0
}

/// Puts one body into a world. Parts of the same body collide, except the pairs body.xml excludes.
/// The exclusions are written as collision groups (one bit per bone), because the GPU cannot call filter functions.
pub fn add_body(world: &mut PhysicsWorld, robot: &MjcfRobot, excluded: &[(String, String)]) -> Fighter {
    let handles = robot.clone().insert_using_multibody_joints(
        &mut world.bodies, &mut world.colliders, &mut world.multibody_joints, &mut world.impulse_joints, MjcfMultibodyOptions::empty());
    let mut bones = Vec::new();
    for (i, b) in handles.bodies.iter().enumerate() {
        let (Some(b), Some(name)) = (b, robot.bodies[i].name.clone()) else { continue };
        bones.push((name, b.body, b.colliders.iter().map(|c| c.handle).collect::<Vec<_>>()));
    }
    let bit = |name: &str| 1u32 << bones.iter().position(|b| b.0 == name).unwrap();
    for (name, _, colliders) in &bones {
        let mut hits = u32::MAX;
        for (a, b) in excluded {
            if a == name { hits &= !bit(b); }
            if b == name { hits &= !bit(a); }
        }
        for c in colliders {
            world.colliders[*c].set_collision_groups(InteractionGroups::new(Group::from_bits_retain(bit(name)), Group::from_bits_retain(hits), InteractionTestMode::And));
        }
    }
    Fighter { root: bones[0].1, bones: bones.into_iter().map(|(n, h, _)| (n, h)).collect() }
}

/// The pairs that may overlap, straight from body.xml
pub fn excluded() -> Vec<(String, String)> {
    let xml = include_str!("../../../body.xml");
    let get = |l: &str, k: &str| l.split(&format!("{k}=\"")).nth(1).unwrap().split('"').next().unwrap().to_string();
    xml.lines().filter(|l| l.contains("<exclude")).map(|l| (get(l, "body1"), get(l, "body2"))).collect()
}

pub fn world() -> PhysicsWorld {
    let mut w = PhysicsWorld::new();
    w.gravity = Vector::new(0.0, 0.0, -9.81);
    w.integration_parameters.dt = STEP;
    w.integration_parameters.num_solver_iterations = 4;
    w.insert(RigidBodyBuilder::fixed().translation(Vector::new(0.0, 0.0, -0.5)), ColliderBuilder::cuboid(20.0, 20.0, 0.5).friction(0.9));
    w
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let (robot, pairs) = (load(), excluded());
    match args.get(1).map(String::as_str) {
        Some("drop") => {
            let mut w = world();
            let f = add_body(&mut w, &robot, &pairs);
            println!("{} bones, {} bodies with the in-between parts", f.bones.len(), w.bodies.len());
            for _ in 0..240 { w.step(); }
            for (n, h) in &f.bones { println!("{n:10} z {:.3}", w.bodies[*h].translation().z); }
        }
        Some("cpu") => {
            let n: usize = args[2].parse().unwrap();
            let secs: f32 = args.get(3).map_or(4.0, |s| s.parse().unwrap());
            let cores = std::thread::available_parallelism().unwrap().get();
            let t = Instant::now();
            let steps: usize = std::thread::scope(|s| {
                let jobs: Vec<_> = (0..cores).map(|c| { let (robot, pairs) = (&robot, &pairs); s.spawn(move || {
                    let mut worlds: Vec<_> = (0..n).filter(|i| i % cores == c).map(|_| { let mut w = world(); add_body(&mut w, robot, pairs); w }).collect();
                    let (t, mut done) = (Instant::now(), 0);
                    while t.elapsed().as_secs_f32() < secs { for w in &mut worlds { w.step(); done += 1; } }
                    done
                }) }).collect();
                jobs.into_iter().map(|j| j.join().unwrap()).sum()
            });
            println!("CPU, {n} bodies on {cores} cores: {:.0}x real time", steps as f32 * STEP / t.elapsed().as_secs_f32());
        }
        _ => println!("usage: engine drop | cpu <bodies> <seconds>"),
    }
}
