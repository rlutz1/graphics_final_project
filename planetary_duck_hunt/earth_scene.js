import * as SceneBuilder from "../util/scene_graph.js";
import * as MeshBuilder from "../util/mesh_generators.js";
import { BoidSceneNode } from "./boid_scene_node.js";
import { BumpyLandSceneNode } from "./terrain_shiz.js"; // import terrain for the land 
import { multiplyMat4Vec4 } from "../util/transitions.js";
import { PLANET_TERRAIN_CONFIG } from "./planet_terrain_config.js"; 

/**
 * a basic earth scene.
 */
export class EarthScene extends SceneBuilder.Scene {

  constructor(planet = "earth") {
    super(); // takes care of base initialization fields.
    this.config = PLANET_TERRAIN_CONFIG[planet] ?? PLANET_TERRAIN_CONFIG.earth;
    this.name = this.config.name;

    this.boids = null; // dummy root node to hold all the boids
    this.lastFrameTime = null;
    
    // init fields for the earth terrain
    this.terrain = null; // dummy root for terrain
    this.sky_color = this.config.sky_color ?? [0.5, 0.7, 0.92] // set sky color
    this.eye_height = 1.5; // how high camera floats ** MAY WANT TO CHANGE
    this.walk_speed = 10.0; // ??? test see if good 
    this.turn_speed = 2; // test val
    this.last_time = null;

    // create a sun w/ set position --> test and change later
    this.sun = null; // for light source
    this.sun_pos = [100, 100, 100]; //sun position in sky

    this.cleared = false; // for basic game logic
    this.mem_cleared = false; // for memory flagging.
    this.totalBoids = 0; // same here
    this.boidsLeft = this.totalBoids;
    this.totalBoidsUiEl = null; // ui updater im allowed to have
  }

  /**
   * init call for the scene. this allows construction of the scene
   * while deferring any heavy loading to the init call when the time
   * comes to actually use the scene. 
   * in this case, we're setting up the renderer through parent class,
   * setting camera, adding a basic point light, and initializing some shitty boids.
   */
  // THEO MADE ASYNCHRONOUS TO LOAD BOIDS
  async init(renderer=null, aspect=1) {
    super.init(renderer); // let the parent take care of basic bookeeping

    // init some shitty basics, lights, camera
    this.set_camera(new SceneBuilder.SpaceCamera({
      "aspect": aspect, // since my canvas is not square
      "fov": Math.PI / 3, // make it a bit wider --> can change but want to try
      "far": 400 // test and change if needed 
    }))

    // add some light to the scene --> use sun & sun position
    this.sun = this.add_light(new SceneBuilder.PointLight({"position": [...this.sun_pos]}))
    
    // init the terrain 
    this.init_terrain();
    
    // ADDED BY THEO TO INIT BOIDS
    this.boidNodes = [];
    this.deadBirds = [];
    this.modules = [];
    this.cPositions = [];
    this.cVelocities = [];
    this.flockGroups = [];
    this.flockNodes = [];
    this.flockStartIndices = []; // where a given flock startst in flattened flock array

    for (let mI = 0; mI < 3; mI++) {
      this.modules[mI] = await createWASMModule();
      this.modules[mI]._initializeBoids();

      const numBoids = this.modules[mI]._getNumBoids();
      this.totalBoids += numBoids;
      this.boidDim = this.modules[mI]._getDim();

      const numPositions = numBoids * this.boidDim;
      this.cPositions[mI] = new Float32Array(this.modules[mI].HEAPU8.buffer, this.modules[mI]._getBoidPositions(), numPositions);
      this.cVelocities[mI] = new Float32Array(this.modules[mI].HEAPU8.buffer, this.modules[mI]._getBoidVelocities(), numPositions);
      this.init_boids(numBoids, this.cPositions[mI], this.cVelocities[mI], mI);
    }

    this.totalBoidsUiEl.innerText = `Birds Remaining: ${this.totalBoids}`; // all boids still here
    this.boidsLeft = this.totalBoids; // for the ui stuff
    this.initialized = true; // set for transition logic in index.html
    this.transition = null; // transition mimicking from the space scene
  } // end function

  /**
   * Initialize the terrain as a new BumpyLand
   * This will create new bumpy land node, build mesh, & add node
   * Once Terrain is init, the camera can be "positioned" @ origin based
   * on terrain ground level
   */
  init_terrain() {
    // allocate new bumby land for eath to terrain
    this.terrain = new BumpyLandSceneNode(this.name, "bumpyland_basic", this.config.terrain ?? {}); // do ,{} inside to add specs later
    // init & build mesh from bumpyland
    this.terrain.init(this.renderer.gl); 
    // add terrain to the scene 
    this.add_node(this.terrain);

    // call function to shift camera to ground level
    this.camera_level();
  }

  /**
   * Shift the planent up/down based on height of the terrain at location
   * Takes eye-height into consideration
   */
  camera_level(){
    // find current point on planet under the camera
    const point_under_cam = this.terrain.vector_to_planet_point([0, 1, 0]); 
    const ground = this.terrain.radius + this.terrain.height_at(point_under_cam);
    this.terrain.position = [0, -(ground + this.eye_height), 0]; // shift planet based on terrain and eye height
  }


/**
   * turning & looking --> same from outer space
   * a/d change yaw ;; mouse changes pitch
   */
  update_perspective(frontend_data, dt) {
    let pitch = this.camera.rotate[0];
    let yaw = this.camera.rotate[1];

    // if(frontend_data.a) yaw -= this.turn_speed * dt; // turning left
    // if(frontend_data.d) yaw += this.turn_speed * dt; // turn right

    // yaw %= 2 * Math.PI;

    // y of the mouse on the canvas --> allow looking up or down 
    if(frontend_data.mouse_y !== undefined){
      const normalized_y = (2 * frontend_data.mouse_y / frontend_data.canvas_height) - 1;
      const max_pitch = Math.PI / 2 - 0.01;
      pitch = normalized_y * max_pitch;
    }

    if (frontend_data.mouse_x !== undefined) {
      const normalized_x = (2 * frontend_data.mouse_x / frontend_data.canvas_width) - 1;
      const max_pitch = (2 * Math.PI) - 0.01;
      yaw = normalized_x * max_pitch;
    }

    this.camera.rotate = [pitch, yaw, 0];
  }

  /**
   * Update the terrain (ROLL) when walking 
   * Same idea with outterspace but plannet needs to roll not shift
   */
  walk_update(frontend_data, dt){
    let direction = 0;
    if (frontend_data.w) direction -= 1;
    if (frontend_data.s) direction += 1;
    if (direction === 0) return;
    const pitch = this.camera.rotate[0];
    const yaw = this.camera.rotate[1];

    const forward = [Math.sin(yaw), 0, -Math.cos(yaw)]; //where the camera faces 

    const forward_x = -Math.sin(yaw) * Math.cos(pitch);
    const forward_y = Math.sin(pitch);
    const forward_z = Math.cos(yaw) * Math.cos(pitch); // flipping sign on this

    // const axis = [-forward[2], 0, forward[0]]; // forward x up 
    // const axis = [forward_x, 0, forward_z]
    const axis = [-forward_z, 0, forward_x]

    const angle = direction * (this.walk_speed * dt) / this.terrain.radius;

    // call roll to account for walking 
    this.terrain.roll(axis, angle);
  }

  /**
   * Update the light relative to position of the camera
   * the camera is constantly moving thus the light will need to change in acordance 
   */
  update_sun(){
    const view = this.camera.get_view_matrix();
    const p = multiplyMat4Vec4(view, [...this.sun_pos, 1]);
    this.sun.position = [p[0], p[1], p[2]];
  }

  /**
   * initialize the boids scene nodes, grouped by a dummy node.
   * right now, they're just the baseline nodes, but if you need to do a like, 
   * class Boids extends SceneNode
   * and customize, go wild -- it's very possible this will be needed to 
   * do more interesting things in the update_transformation_matrix which by default just does a TRS.
   */
  // COMPLETELY REPLACED BY THEO
  init_boids(num_boids, positions, velocities, flockIndex) {
    // Create a separate group for this flock
    const boids = new SceneBuilder.GroupSceneNode();

    this.flockGroups[flockIndex] = boids;
    this.flockNodes[flockIndex] = [];

    // Remember where this flock starts in the flattened boidNodes array
    this.flockStartIndices[flockIndex] = this.boidNodes.length;

    // Mesh and material shared by every bird in this flock
    const boid_mesh = new SceneBuilder.Mesh(this.renderer.gl, MeshBuilder.gen_cone_mesh());
    const boid_material = new SceneBuilder.Material({
      "ka": [0.19225, 0.19225, 0.19225],
      "kd": [0.50754, 0.50754, 0.50754],
      "ks": [0.508273, 0.508273, 0.508273],
      "shininess": 51.2,
      "transparency": 1.0
    });
    const texture = new SceneBuilder.Texture(this.renderer.gl, "./textures/skin.png");

    // Create the individual birds
    for (let i = 0; i < num_boids; i++) {
      const offset = i * this.boidDim;

      const x = positions[offset];
      const y = positions[offset + 1];
      const z = positions[offset + 2];

      const vx = velocities[offset];
      const vy = velocities[offset + 1];
      const vz = velocities[offset + 2];

      const boid = new BoidSceneNode(`${flockIndex}_${i}`, "texture_bump_mapping_basic");
      boid.init(boid_mesh, boid_material, texture);

      // Scale the simulation coordinates within the flock group
      const scale = 4;
      const heightOffset = this.terrain.radius + 2 * scale;
      const angle = (Math.PI / 2) * flockIndex;
      boid.position = this.rotateZ(
        x * scale,
        y * scale + heightOffset,
        z * scale,
        angle
      );


      boid.velocity = [vx, vy, vz];
      boid.rotation = this.velocityToRotation(vx, vy, vz);

      // Store in both the flock-specific and flattened arrays
      this.flockNodes[flockIndex].push(boid);
      this.boidNodes.push(boid);

      boids.add_child(boid);
    }

    // Attach this flock to the terrain
    this.terrain.add_child(boids);
  }
  

  // Helper to rotate about planet z axis
  rotateZ(x, y, z, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);

    return [
      x * c - y * s,
      x * s + y * c,
      z
    ];
  }

  // HELPER ADDED BY THEO TO ROTATE CONES
  velocityToRotation(vx, vy, vz) {
    const mag = Math.sqrt(vx*vx + vy*vy + vz*vz);

    if (mag < 1e-6) return null;

    // Normalize velocity
    vx /= mag;
    vy /= mag;
    vz /= mag;

    // Rotate around X to account for vertical component
    const rx = Math.atan2(vz, Math.sqrt(vx*vx + vy*vy));

    // Rotate around Z to account for horizontal direction
    const rz = -Math.atan2(vx, vy);

    return [rx, 0, rz];
  }

  /**
   * creating earth terrain (trying to atleast :P)
   * will create a sphere from the scenebuilder and need to adjust the mesh 
   * to create bumps 
   * will probably add functions to scene builder for the bumbs and landscape stuff 
   */

  /**
   * called once every rendering call from index.html.
   * this is where any global game logic, scene component updates
   * should be occurring that need per-render-call updates.
   */
  // THEO modified a bit here, mostly changed camera mechanics, then reverted 
  // back cause im too stupid 
  render(frontend_data={}) {
    if (this.transition) { // if i have clicked the button
      const tr = this.transition;
      if (tr.start == null) {
        tr.start = frontend_data.delta_time; // for tracking the fade
      } // end if
      const t = Math.min((frontend_data.delta_time - tr.start) / tr.duration, 1);
      
      const ease = t * t * (3 - 2 * t);
      this.camera.fov = tr.start_fov * (1 + 0.9 * ease); // Narrow the FOV
      this.fade = ease;

      if (t >= 1) {
          // if not all boids completely cleared on leave, make sure to free and leave.
        if (!this.cleared) {
          if (!this.mem_cleared) {
            for (const module of this.modules) {
              module._freeBoids();
            } // CLEAR MEMORY!!
            this.mem_cleared = true; // set this flag for safety
            console.log("clear bc transition over and not clear");
          } // end if
        } // end if
        this.is_over = true; // set flag for index.html to switch
      } // end if

      frontend_data = {}; // empty the frontend data while rendering

    } else { // not currently transitioning

      if (frontend_data.leave) { // a button to be pressed
        this.start_transition(); // start transition out.
      } // end if

      // run everything else regardless
      const now = performance.now();

      if (this.lastFrameTime !== null) {
        const delT = (now - this.lastFrameTime) / 1000.0;
        for (let mI = 0; mI < this.modules.length; mI++) {
          this.modules[mI]._advanceBoids(delT);
        }
        this.update_boids();
        this.update_dead_birds(delT);

        this.update_perspective(frontend_data, delT);
        this.walk_update(frontend_data, delT);
        this.camera_level();
        this.update_sun();
      }

      this.lastFrameTime = now;
      super.update_all_transformations(); // update all transformation nodes.
      if (frontend_data.shoot) this.shoot();
      this.totalBoidsUiEl.innerText = `Birds Remaining: ${this.boidsLeft}`; // update ui on bird hit      
      
      // ADDED FOR BASIC GAME LOGIC LOOP!
      // if we cleared on this loop, set the flag and clear all memory only once on this clearing
      if (!this.cleared && this.boidsLeft == 0) {
        this.cleared = true; // game logic flag.

        if (!this.mem_cleared) {
          for (const module of this.modules) {
            module._freeBoids();
          }
          this.mem_cleared = true; // to protect against a double free
          console.log("clear on complete");
        } // end if
      
      } // end if
    
    } // end if

    super.render(this.sky_color);  // let the renderer do it's draw thing
    
  } // end function

 /**
  * whatever needs to be done when switching back to space from planet.
  */ 
  reset() {
    this.camera.fov = this.transition.start_fov; // reset the fov
    this.transition = null; // null this out for render logic
    this.is_over = false; // no longer over 
    this.initialized = false; // this isn't really used rn, but keeping here.
  } // end function

  /**
   * ported over from space.
   */
  start_transition() {
    if (this.transition) {
      return;
    } // end if
    this.transition = {
      start : null,
      duration : 2,
      start_fov: this.camera.fov
    };
  } // end function
  

  // BIRD BUSINESS (just grab positions/velocities from heap)
  update_boids() {
    for (let f = 0; f < this.flockNodes.length; f++) {
      const nodes = this.flockNodes[f];
      const positions = this.cPositions[f];
      const velocities = this.cVelocities[f];

      const startIndex = this.flockStartIndices[f];

      for (let i = 0; i < nodes.length; i++) {
        const globalIndex = startIndex + i;
        const bird = this.boidNodes[globalIndex];

        if (!bird) continue;

        const offset = i * this.boidDim;
        const scale = 4;
    
        const angle = (Math.PI / 2) *f;
        const heightOffset = this.terrain.radius + 2 * scale;
        bird.position = this.rotateZ(
          positions[offset] * scale,
          positions[offset + 1] * scale + heightOffset,
          positions[offset + 2] * scale,
          angle
        );

        // Check distance from planet center
        const pos = bird.position;
        const length = Math.hypot(pos[0], pos[1], pos[2]);

        const dir = [
          pos[0] / length,
          pos[1] / length,
          pos[2] / length
        ];

        // Find terrain surface at this direction, establish minRadius (center to bird)
        const groundRadius = this.terrain.radius + this.terrain.height_at(dir);
        const minRadius = groundRadius + 2;

        if (length < minRadius) {
          bird.position = [
            dir[0] * minRadius,
            dir[1] * minRadius,
            dir[2] * minRadius
          ];
        }

        bird.velocity = [
          velocities[offset],
          velocities[offset + 1],
          velocities[offset + 2]
        ];

        const [vx, vy, vz] = bird.velocity;
        const rot = this.velocityToRotation(vx, vy, vz);

        if (rot !== null) {
          bird.rotation = rot;
        }
      }
    }
  }



  // SHOOTING FUNCTIONS ADDED BY THEO
  rayHitsSphere(origin, direction, center, radius) {
    const oc = [
      origin[0] - center[0],
      origin[1] - center[1],
      origin[2] - center[2]
    ];

    const b = 2 * (
      oc[0] * direction[0] +
      oc[1] * direction[1] +
      oc[2] * direction[2]
    );

    const c =
      oc[0] * oc[0] +
      oc[1] * oc[1] +
      oc[2] * oc[2] -
      radius * radius;

    const discriminant = b*b - 4*c;

    if (discriminant < 0) return null;

    const t = (-b - Math.sqrt(discriminant)) / 2;

    return t >= 0 ? t : null;
  }

  shoot() {
    const origin = [0, 0, 0];
    const direction = this.get_shoot_direction();

    let closestBird = null;
    let closestDistance = Infinity;

    for (let i = 0; i < this.boidNodes.length; i++) {
      const bird = this.boidNodes[i];

      if (!bird) continue;

      const matrix = bird.transformation_matrix;

      const center = [
        matrix[12],
        matrix[13],
        matrix[14]
      ];

      const distance = this.rayHitsSphere(
        origin,
        direction,
        center,
        0.5
      );

      if (distance !== null && distance < closestDistance) {
        closestDistance = distance;
        closestBird = i;
      }
    }

    if (closestBird !== null) {
      const bird = this.boidNodes[closestBird];

      // Keep the bird in the scene graph so it can fall.
      this.deadBirds.push({
        node: bird,
        fallSpeed: 0
      });

      // Remove it from the live flock's scene graph group.
      if (bird.parent) {
        bird.parent.remove_child(bird);
      }

      // Attach it to the terrain instead, so it remains visible
      // and can be animated independently of its flock.
      this.terrain.add_child(bird);

      // Prevent update_boids() from moving it again.
      this.boidNodes[closestBird] = null;

      this.boidsLeft--;

      console.log("another opp down", closestBird);
  }
  }


  update_dead_birds(delT) {
    for (const dead of this.deadBirds) {
      const pos = dead.node.position;

      // Direction from the planet's local origin
      const length = Math.sqrt(
        pos[0] * pos[0] +
        pos[1] * pos[1] +
        pos[2] * pos[2]
      );

      const dir = [
        pos[0] / length,
        pos[1] / length,
        pos[2] / length
      ];

      // Terrain surface distance from planet center
      const groundRadius = this.terrain.radius + this.terrain.height_at(dir);

      const altitude = length - groundRadius;

      if (altitude <= 0) {
        const surface = this.terrain.surface_point(dir);
        dead.node.position = surface;
        dead.fallSpeed = 0;
        continue;
      }

      dead.fallSpeed += 9.8 * delT;

      const fallDistance = dead.fallSpeed * delT;

      if (fallDistance >= altitude) {
        dead.node.position = this.terrain.surface_point(dir);
        dead.fallSpeed = 0;
      } else {
          dead.node.position = [
            pos[0] - dir[0] * fallDistance,
            pos[1] - dir[1] * fallDistance,
            pos[2] - dir[2] * fallDistance
          ];
      }
    }
  }

  get_shoot_direction() {
    const pitch = this.camera.rotate[0];
    const yaw = this.camera.rotate[1];

    return [
      Math.sin(yaw) * Math.cos(pitch),
      -Math.sin(pitch),
      -Math.cos(yaw) * Math.cos(pitch)
    ];
  }
} // end class