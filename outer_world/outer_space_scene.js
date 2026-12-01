import * as SceneBuilder from "../util/scene_graph.js";
import * as MeshBuilder from "../util/mesh_generators.js";
import * as PlanetBuilder from "./planet_scene_node.js";
import * as SpaceshipBuilder from "./spaceship_scene_node.js";
import { matMul, mat4Identity } from '../util/transitions.js';
import { buildSpaceship } from "./spaceship_scene_node.js";


export class OuterSpaceScene extends SceneBuilder.Scene {
  
  constructor() {
    super(); // takes care of base initialization fields.
    this.name = "Space";

    this.solar_system = null; // the solar system in an accessible way.
    this.day = 0; // days passing.
    this.days_per_second = 10; // how to register how many days occur in a second for planet orbits
    this.distance_const = 45; // a constant used in distance normalization.
    this.radius_const = 2.0; // constant used to scale up the planets JUST a little respective to normalized radius.
    this.game_over = false; // general control for hit too many times
    this.random_obstacle_spawn_chance = 0.8; // if random number gen over 0.8, spawn a rando
    this.hit_point_ui_el = null; // an html element to alter based on the hit points of the hit points
    this.location_ui_el = null; // for updating the location on transition

    this.transition = null;
    // this.fade = 0;
  }

  /**
  * init call for the scene. this allows construction of the scene
  * while deferring any heavy loading to the init call when the time
  * comes to actually use the scene. 
  * in this case, we're setting up the renderer through parent class,
  * setting camera, adding a basic point light, and initializing some shitty boids.
  */
  init(renderer=null, aspect=1) {
    super.init(renderer); // let the parent take care of basic bookeeping

    // initialize the solar system
    this.init_solar_system();

    // set specific space cam
    const camera = new SceneBuilder.SpaceCamera({
      "aspect": aspect, // since my canvas is not square
      "far": 150
    });
    // camera.translate = [0, -10, 0];
    this.set_camera(camera);

    this.sun_light = new SceneBuilder.SunLight({"position": this.solar_system.sun.position});
    this.fill_light = new SceneBuilder.FillLight();
    // add sun point light and directional light.
    this.add_light(this.sun_light);
    this.add_light(this.fill_light);
  } // end function
  
  
  /**
   * basic top level, to be added on to initialization of all things in the solar system.
   */
  init_solar_system() {
    this.solar_system = {}; // for readability -- to actually render, add root nodes/hierarchy

    // init sun and planets, etc
    const sun = this.init_sun();
    this.solar_system.sun = sun; // for easy access more than anything
    
    const planets = this.init_planets();
    this.solar_system.planets = planets; // can make this more specific if needed
    
    const spaceship = this.init_spaceship();
    this.spaceship = spaceship; // again, easy access if needed.
    this.update_hit_point_display(); // update the ui for this
    
    const asteroid_belt = this.init_asteroid_belt();
    this.solar_system.asteroid_belt = asteroid_belt; // asteroid belt 

    const random_obstacles = this.init_random_obstacles();
    this.solar_system.random_obstacles = random_obstacles; // a grouper node with random obstacles
    
    const background = this.init_background();
    this.solar_system.background = background; // the background mimcry

    this.normalize_distance(); // normalize the distances of all planets for viewing pleasure
    this.normalize_radii(); // same thing here.

    // rendering requirements: 
    this.add_node(sun); // add as a root so that it behaves as the "origin" of this scene
    planets.forEach((p) => {
      // add all planets as children of the sun for positioning to carry through when moving scene.
      sun.add_child(p);
    });
    asteroid_belt.forEach((a) => {
      // add all asteroids as children of the sun for positioning to carry through when moving scene.
      sun.add_child(a);
    });
    this.add_node(spaceship); // spaceship to daddy sceen
    this.add_node(random_obstacles); // these can be their own root nodes
    this.add_node(background); // background
  } // end function

  /**
   * update the html element with the current hit points
   * left on the spaceship
   */
  update_hit_point_display() {
    if (this.hit_point_ui_el && this.spaceship) {
      if (this.spaceship.health == 0) {
        this.hit_point_ui_el.innerText = `Ship Health Remaining: NONE`;
      } else {
        this.hit_point_ui_el.innerText = `Ship Health Remaining: ${this.spaceship.health}`;
      } // end if
    } // end if
  } // end function

  /**
   * grab from liz: normalize the distance from sun of each 
   * planet with respect to the max distance so she looks much better.
   */
  normalize_distance() {
    let max_distance = 0;
    for(let i = 0; i < this.solar_system.planets.length; i++){
      const distance = this.solar_system.planets[i].data.distance_km;
      if(distance > max_distance){
          max_distance = distance;
      } // end if
    } // end loop

    this.solar_system.planets.forEach((p) => {
      const normalizedDistance = p.data.distance_km / max_distance;
      p.update_display_distance(Math.sqrt(normalizedDistance) * this.distance_const);
    });

    this.solar_system.asteroid_belt.forEach((a) => {
      const normalizedDistance = a.data.distance_km / max_distance;
      a.update_display_distance(Math.sqrt(normalizedDistance) * this.distance_const);
    });
  } // end function

  /**
   * grab from liz: normalize the radius's of the planets with
   * respect to the largest one, leaving the sun always largest with
   * radius 2.
   */
  normalize_radii() {
    let max_radius = 0;
    for(let i = 0; i < this.solar_system.planets.length; i++){
      const radius = this.solar_system.planets[i].data.radius_km;
      if(radius > max_radius){
          max_radius = radius;
      } // end if
    } // end loop

    this.solar_system.planets.forEach((p) => {
      const normalized_radius = p.data.radius_km / max_radius;
      p.update_radius(Math.sqrt(normalized_radius) * this.radius_const);
    });

    this.solar_system.asteroid_belt.forEach((a) => {
      const normalized_radius = a.data.radius_km / max_radius;
      a.update_radius(Math.sqrt(normalized_radius) * this.radius_const);
    });
  } // end function

  /**
   * create a new grouper node for all the randoms
   */
  init_random_obstacles() {
    const mesh = new SceneBuilder.Mesh(this.renderer.gl, MeshBuilder.gen_planet_mesh(
      1, // radius -- placeholder!
      30, 30, // vSteps, uSteps
      [0.2, 0.4, 0.9], 
      0 // adding a texture bump mapping to these
    )); // generate a basic planet mesh
    const material = new SceneBuilder.PlanetMaterial({ // create a material -- constants from liz's file
      "ka": [0.4, 0.4, 0.4], 
      "kd": [0.5, 0.5, 0.5],
      "ks": [0.3, 0.3, 0.3], 
      "shininess": 20, 
      "metallic": 0,
      "emissive": 0, 
      "flat": false
    });
    const texture = new SceneBuilder.Texture(this.renderer.gl, "./outer_world/textures/asteroid.jpg"); // todo -- pull this out
    const random_group = new SceneBuilder.GroupSceneNode();
    random_group.set_mesh(mesh).set_material(material).set_texture(texture);
    return random_group; // grouper node to keep it a little more organized
  } // end function

  /**
   * initialize the background mimckry
   */
  init_background() {
    // TODO: not great to use basic spaceship
    // const background = new PlanetBuilder.BackgroundSceneNode("background", "spaceship_basic");
    const background = new PlanetBuilder.BackgroundSceneNode("background", "space_background_basic");
    const mesh = new SceneBuilder.Mesh(this.renderer.gl, MeshBuilder.gen_sphere_mesh(
      background.radius, // radius -- placeholder!
      0.05, 0.05, // vSteps, uSteps
      [0.5, 0.5, 0.5]
    )); // generate a basic sphere mesh
    const material = new SceneBuilder.PlanetMaterial({ // create a material -- constants from liz's file
      "ka": [0.7, 0.7, 0.7], 
      "kd": [0.85, 0.85, 0.85],
      "ks": [0.5, 0.5, 0.5], 
      "shininess": 40
    });
    const texture = new SceneBuilder.Texture(this.renderer.gl, "./outer_world/textures/blue_nebulae_1.png"); // neat
    // const texture = new SceneBuilder.Texture(this.renderer.gl, "./outer_world/textures/stars_better.png"); // also neat, darker but harder to see


    background.set_mesh(mesh).set_material(material).set_texture(texture); 
    // background.scale = [75, 75, 75] // BIG BOY
    background.center = this.spaceship.center;
    background.position = this.spaceship.position;
    // update this as well in case i use it
    // background.bounding_shape.radius = ; 
    background.bounding_shape.center_x = this.spaceship.center[0];
    background.bounding_shape.center_y = this.spaceship.center[1];
    background.bounding_shape.center_z = this.spaceship.center[2];
    
    return background;
  } // end function 

  /**
   * initialize the asteroid belt babies
   */
  init_asteroid_belt() {
    const asteroids = [];

    // TODO: may switch to diff mesh for all so that colors can be diff, but
    // if texture mapping, color shouldn't matter, so same mesh is fine!

    // for now, same mesh and material for all.
    const mesh = new SceneBuilder.Mesh(this.renderer.gl, MeshBuilder.gen_planet_mesh(
        1, // radius -- placeholder!
        30, 30, // vSteps, uSteps
        [0.2, 0.4, 0.9], 
        0 // adding a texture bump mapping to these
      )); // generate a basic planet mesh
      const material = new SceneBuilder.PlanetMaterial({ // create a material -- constants from liz's file
          "ka": [0.4, 0.4, 0.4], 
          "kd": [0.5, 0.5, 0.5],
          "ks": [0.3, 0.3, 0.3], 
          "shininess": 20, 
          "metallic": 0,
          "emissive": 0, 
          "flat": false
      });

    for (let i = 0; i < 100; i++) {
      const new_asteroid = new PlanetBuilder.AsteroidObstacle(); 
      const texture = new SceneBuilder.Texture(this.renderer.gl, new_asteroid.data.texture_path); // todo -- pull this out
      new_asteroid.set_mesh(mesh).set_material(material).set_texture(texture); // TODO: texture set here.
      asteroids.push(new_asteroid);
    } // end loop
    return asteroids;
  } // end function

  /**
   * just a little method to wrap up the planet creation as a generality.
   * can tune as needed.
   */
  init_planets() {
    const planets = [];

    // TODO: may switch to diff mesh for all so that colors can be diff, but
    // if texture mapping, color shouldn't matter, so same mesh is fine!

    // for now, same mesh and material for all.
    const mesh = new SceneBuilder.Mesh(this.renderer.gl, MeshBuilder.gen_planet_mesh(
        1, // radius -- placeholder!
        30, 30, // vSteps, uSteps
        [0.2, 0.4, 0.9], 
        0 // adding a texture bump mapping to these
      )); // generate a basic planet mesh
      const material = new SceneBuilder.PlanetMaterial({ // create a material -- constants from liz's file
        "ka": [0.4, 0.4, 0.4], 
        "kd": [0.9, 0.9, 0.9],
        "ks": [0.5, 0.5, 0.5], 
        "shininess": 40, 
        "metallic": 0,
        "emissive": 0, 
        "flat": false
      });

    for (const [planet, data] of Object.entries(PlanetBuilder.PLANET_DATA)) {
      const texture = new SceneBuilder.Texture(this.renderer.gl, data.texture_path);
      const new_planet = new PlanetBuilder.PlanetSceneNode(planet.name, "planet_basic", data);        
      new_planet.set_mesh(mesh).set_material(material).set_texture(texture); // TODO: texture set here.
      planets.push(new_planet);
    } // end loop
    return planets;
  } // end function

  /**
   * initialize the sun specifically
   */
  init_sun() {
    const sun = new PlanetBuilder.SunSceneNode(
      "Sun", 
      "planet_basic", 
      PlanetBuilder.SUN_DATA.sun
    );
    const mesh = new SceneBuilder.Mesh(this.renderer.gl, MeshBuilder.gen_planet_mesh(
      sun.radius, // radius (pulled from liz's stuff)
      30, 30, // vSteps, uSteps
      PlanetBuilder.SUN_DATA.sun.color, 
      0 // color for now, texture later! TODO
    )); // generate a basic planet mesh
    const material = new SceneBuilder.PlanetMaterial({ // create a material -- constants from liz's file
      "ka": [0.0, 0.0, 0.0], 
      "kd": [0.0, 0.0, 0.0],
      "ks": [0.0, 0.0, 0.0], 
      "shininess": 1, 
      "metallic": 0,
      "emissive": 1.0, 
      "flat": false
    });
    const texture = new SceneBuilder.VideoTexture(this.renderer.gl, PlanetBuilder.SUN_DATA.sun.texture_path);

    sun.set_mesh(mesh).set_material(material).set_texture(texture); // TODO: texture set here.
    return sun;
  } // end function

  /**
   * right now this is wrapper only in order to keep any hierarchy
   * or building complexity in the spaceship node implementation.
   */
  init_spaceship() {
    const spaceship = new SpaceshipBuilder.SpaceshipSceneNode();
    spaceship.init(this.renderer.gl);
    return spaceship;
  } // end function

  /**
   * called once every rendering call from index.html.
   * this is where any global game logic, scene component updates
   * should be occurring that need per-render-call updates.
   */
  render(frontend_data={}) {
    // yada yada, do whatever the scene needs to do at a global scale,
    // such as run collision detection with player, did i hit a boid, etc.
    
    if (!this.game_over) {

      // transition to another planet on collide
      if (this.transition) {
        const tr = this.transition; // short name
        // If this is the first run it records the start time for the transition
        if (tr.start == null) {
          tr.start = frontend_data.delta_time;
        }
        // Calculates the progress of the transition (0 - 1) If a frame lasts slightly past the time (2), the min catches that
        const t = Math.min((frontend_data.delta_time - tr.start) / tr.duration, 1);
        
        //Cubic function to ease the transition 
        const ease = t * t * (3 - (2 * t));
        //this.camera.fov = tr.start_fov * (1 - 0.9 * ease); // Narrow the FOV
        //this.fade = ease;

        if (t >= 1) {
          this.is_over = true; // trigger for index
        }

        if (tr.start_translate == null) {
          // Gets the starting translation of the camera for the transition
          tr.start_translate = [...this.camera.translate];
          // Gets the ship size for scaling
          tr.start_scale = [...this.spaceship.scale];  
        }
        const dist = 0.5;
        this.camera.translate = tr.start_translate.map((v, i) => v + tr.normal[i] * dist * ease);
        this.spaceship.scale = tr.start_scale.map((v) => v * (1 - (0.99 * ease)));
        this.update_all_transformations();
        frontend_data = {}; // empty the frontend data while rendering

      } else { // otherwise, carry on with processing, no transition
        // update the time on all planets so orbits can be updated correctly
        if (frontend_data.delta_time) {
          this.day = (frontend_data.delta_time * this.days_per_second); // update the day of the system
          this.update_solar_system();
        } // end if

        if (Math.random() > this.random_obstacle_spawn_chance) {
          this.spawn_new_obstacle();
        } // end if

        // handle input
        this.handle_input(frontend_data); // figure out how to move based on input
        // carry out all updates from last time
        this.update_all_transformations(); // update all the transformation nodes, using the override guy below.

        // need to now deal with dynamic input affecting the 
        // world/"moving the spaceship" and hitting things.
        // TODO: don't need to update_all_transforms every time, it's over kill, replace with necessary center changer only.
        if (this.spaceship.hit_recovery) {
          // update the recovery timer 
          this.spaceship.recovery_timer += frontend_data.time_since_last_render;

          // if we don't need to be in this state anymore, reset all things.
          if (this.spaceship.recovery_timer >= this.spaceship.recovery_time_limit) { 
            this.spaceship.hit_recovery = false; // reset the state
            this.spaceship.recovery_timer = 0; // reset the recovery timer to 0 for next hit.
            this.spaceship.curr_bounce_speed = this.spaceship.init_bounce_speed; // reset the speed
            this.spaceship.bounce_dir = [0, 0, 0]; // for clarity
          } else {
            // moving everything away from me in the direction identified by the normal of the collision detector.
            // not accounting for direction of the movement of the object right now.
            this.camera.translate = [
              this.camera.translate[0] - (this.spaceship.bounce_dir[0] * this.spaceship.curr_bounce_speed[0] * frontend_data.time_since_last_render),
              this.camera.translate[1] - (this.spaceship.bounce_dir[1] * this.spaceship.curr_bounce_speed[1] * frontend_data.time_since_last_render),
              this.camera.translate[2] - (this.spaceship.bounce_dir[2] * this.spaceship.curr_bounce_speed[2] * frontend_data.time_since_last_render)
            ];

            // dampen down with each render to come to a clean slowing.
            this.spaceship.curr_bounce_speed = [
              this.spaceship.curr_bounce_speed[0] * this.spaceship.bounce_dampen,
              this.spaceship.curr_bounce_speed[1] * this.spaceship.bounce_dampen,
              this.spaceship.curr_bounce_speed[2] * this.spaceship.bounce_dampen
            ];

            this.camera.perturb(); // perturb the camera a little but additional to the current camera motions
            // carry out all updates from last time
            this.update_all_transformations(); // update all the transformation nodes, using the override guy below.
          } // end if
        } else {
          this.handle_obstacle_collisions(); // need to see if i hit an obstacle and do state changes
        } // end if
         
        this.handle_planet_collisions(); // deal with planet collisions (including sun) as their own thing.
        // carry out all updates from last time
        this.update_all_transformations(); // update all the transformation nodes, using the override guy below.
      } // end if

      // render call! only when not in transition over mode so i can reset some camera stuff above.
      super.render([0, 0, 0]);  // let the renderer do it's draw thing
    } // end if
    
  } // end function

  /**
   * whatever needs to be done when switching back to space from planet.
   */
  reset() {
    this.spaceship.scale = this.transition.start_scale; // resets the spaceship size when returning to space
    this.camera.fov = this.transition.start_fov; // reset the fov
    this.transition = null; // null this out for render logic
    this.is_over = false; // no longer over 
    this.camera.translate = [ // ensure i'm not still colliding with the planet lol, not great but okay
      this.camera.translate[0], this.camera.translate[1] - 15, this.camera.translate[2]
    ];
  } // end function


  /**
   * start a transition to a planet scene.
   */
  start_transition(planet, normal) {
    if (this.transition) {
      return;
    }
    this.transition = {
      start : null,
      duration : 2,
      start_fov: this.camera.fov,
      planet: planet, // for ui response
      normal: normal // The spaceship can move towards the planet on the normal vector
    };
  }

  /**
   * generally, update anything that is moving dynamically
   * over time.
   */
  update_solar_system() {
    this.solar_system.planets.forEach((p) => {
      p.update_orbit(this.day);
    });
    this.solar_system.asteroid_belt.forEach((a) => {
      a.update_orbit(this.day);
    });

    const clean_up = []
    this.solar_system.random_obstacles.children.forEach((o) => {
      if (o.dead) {
        clean_up.push(o);
      } else {
        o.update_trajectory(this.day);
      } // end if
    });
    for (const dead_obstacle of clean_up) {
      this.solar_system.random_obstacles.remove_child(dead_obstacle);
    } // end loop
  } // end function

  /**
   * spawn a new obstacle on the circumference of the background sphere
   * with a random speed, trajectory and sizing. for fun.
   */
  spawn_new_obstacle() {
    // add a random obtacle to the scene for EXCITMENT
    const new_obstacle = new PlanetBuilder.RandomAsteroidObstacle();
    new_obstacle.lifetime += this.day; // when they die and can be removed from the scene for funsies
    new_obstacle
      .set_mesh(this.solar_system.random_obstacles.mesh)
      .set_material(this.solar_system.random_obstacles.material)
      .set_texture(this.solar_system.random_obstacles.textures);

    // use parametric form to pick a random point on the circumference of the background
    // also, must allow camera translation passed through to the obstacle for avoidance movement
    // BUT must negate the current translation for generation to stay around the player.
    const theta = Math.random() * (2 * Math.PI);
    const phi =  Math.random() * (Math.PI);
    const x = this.solar_system.background.position[0] + this.solar_system.background.radius * Math.sin(phi) * Math.cos(theta) - this.camera.translate[0];
    const y = this.solar_system.background.position[1] + this.solar_system.background.radius * Math.sin(phi) * Math.sin(theta) - this.camera.translate[1];
    const z = this.solar_system.background.position[2] + this.solar_system.background.radius * Math.cos(phi) - this.camera.translate[2];
    // init position on the circumference of the background (sphere)
    new_obstacle.position = [x, y, z];

    // rando trajectory -- will be normalized
    new_obstacle.set_trajectory([
      Math.random() * 2 - 1, // -1, 1
      Math.random() * 2 - 1,
      Math.random() * 2 - 1
    ]);
    this.solar_system.random_obstacles.add_child(new_obstacle);
  } // end function

  /**
   * normal movement through the scene because i haven't been hit by anything.
   */
  handle_input(frontend_data) {
    // w/s are a move forward/back.
    // a/d are left/right rotation
    // mouse on screen registers only up/down tilt, turning y position on canvas to a degree in radians.

    // left rotate
    if (frontend_data.a) {
      this.camera.rotate = [
        this.camera.rotate[0],
        (this.camera.rotate[1] - this.spaceship.rotation_speed) % (2 * Math.PI), 
        this.camera.rotate[2]
      ]
    } // end if

    // right rotate
    if (frontend_data.d) {
      this.camera.rotate = [
        this.camera.rotate[0],
        (this.camera.rotate[1] + this.spaceship.rotation_speed) % (2 * Math.PI),
        this.camera.rotate[2]
      ]
    } // end if

    // set the pitch angle to an angle that is specified by the y coordinate of the mouse
    if (frontend_data.mouse_y) {
      const normalized_y = (2 * frontend_data.mouse_y / frontend_data.canvas_height) - 1; // normalize to [-1, 1]
      const max_pitch = Math.PI / 2 - 0.01; // - 0.01 to avoid a wrap around
      this.camera.rotate[0] = normalized_y * max_pitch; // make a degree in radians
    } // end if

    const yaw = this.camera.rotate[1]; // the rotation around the y axis, left/right motion
    const pitch = this.camera.rotate[0]; // the rotation around the x axis, up/down tilting

    // the calculations of how to move forward considering the direction of
    // my camera view at this moment. includes up/down/left/right direction in the motion.
    // can derive from using direction vector [0, 0, -1] (always move in negative z)
    // and calculating R(y)*R(x)*[0, 0, -1]*V
    // and that flips the direction in which to move the scene in terms of tranlation
    // with consideration to your current orientation, giving impression you are moving in direction you're pointed in.
    // this is the DIRECTION * HOW MUCH you should move the scene in.
    let forward_x = -Math.sin(yaw) * Math.cos(pitch) * this.spaceship.velocity[0];
    let forward_y = Math.sin(pitch) * this.spaceship.velocity[1];
    let forward_z = Math.cos(yaw) * Math.cos(pitch) * this.spaceship.velocity[2]; // flipping sign on this

    // forward motion
    if (frontend_data.w) {
      // move things backward
      this.camera.translate = [
        this.camera.translate[0] + forward_x,
        this.camera.translate[1] + forward_y,
        this.camera.translate[2] + forward_z
      ];
    } // end if

    // backward motion
    if (frontend_data.s) {
      // move things forward
      this.camera.translate = [
        this.camera.translate[0] - forward_x,
        this.camera.translate[1] - forward_y,
        this.camera.translate[2] - forward_z
      ];
    } // end if
  } // end function

  /**
   * check for collision with obstacles in the scene.
   */
  handle_obstacle_collisions() {
    const obstacle_collide = this.obstacle_collision_check();
    if (obstacle_collide) {
      this.spaceship.health -= 1; // dec health
      this.update_hit_point_display(); // update ui
      if (this.spaceship.health == 0) { this.game_over = true; return;}
      this.spaceship.hit_recovery = true; // in hit recovery state
      this.spaceship.recovery_timer = 0; // set timer to 0
      this.spaceship.curr_bounce_speed = this.spaceship.init_bounce_speed; // reset speed
      this.spaceship.bounce_dir = obstacle_collide.normal; // the surface normal as calculated between bounding sphere centers; the DIRECTION to push 
    } // end if
  } // end function

  /**
   * handle a planet collision. this will end up triggering a scene transition.
   * so needs to be accounted for at a later point. removing this to clean out the 
   * scene render call a bit.
   */
  handle_planet_collisions() {
    // now, if a planet does collide, we want to alter the direction vector a bit
    // planet_collide, if not null, returns the normalized directional vector
    // from centroid A -> B (A is spaceship, B is a planet/sun).
    // so we're going to subtract out the part of movement we don't want from the current
    // Ry*Rx*[0, 0, -1]*V direction
    // lets see if we collided with a planet
    const planet_collide = this.spaceship_planet_collision_check();

    if (planet_collide) { 
      const normal = planet_collide.normal; // the surface normal as calculated between bounding sphere centers; the DIRECTION to push 
      const penetration = planet_collide.overlap; // this is HOW MUCH we should push in the norm direction

      // simply correct the position here before we apply the rotation of the direction vector
      // this will push the scene in the opposing direction
      this.camera.translate = [
        this.camera.translate[0] - normal[0] * penetration,
        this.camera.translate[1] - normal[1] * penetration,
        this.camera.translate[2] - normal[2] * penetration
      ];
     
      this.start_transition(planet_collide.planet, normal); // TRIGGER transition
      // update ui
      this.location_ui_el.innerText = `Entering: ${planet_collide.planet}`;

    } // end if
  } // end function

  /**
   * checking all the obstacles for a collision
   */
  obstacle_collision_check() {
    const asteroids = this.solar_system.asteroid_belt;
    const randoms = this.solar_system.random_obstacles.children;

    // check for asteroid collision with ship
    let n = []; let overlap = 0; let intersect = false;
    for (const shape of this.spaceship.bounding_shape) {
      for (const a of asteroids) {
        if (shape.intersect(a.bounding_shape)) {
          console.log(`hit ${a.data.name}`)
          const d = [
            shape.center_x - a.bounding_shape.center_x, 
            shape.center_y - a.bounding_shape.center_y, 
            shape.center_z - a.bounding_shape.center_z, 
          ];
          const d_mag = Math.sqrt(d[0]*d[0] + d[1]*d[1] + d[2]*d[2]);
          const overlap_temp = shape.radius + a.bounding_shape.radius - d_mag;
          if (overlap_temp > overlap) { 
            overlap = overlap_temp;
            n = [d[0]/d_mag, d[1]/d_mag, d[2]/d_mag]; 
          } 
          intersect = true;
        } // end if
      } // end loop
    } // end loop

    if (intersect) { return {normal: n, overlap: overlap}; }

    for (const shape of this.spaceship.bounding_shape) {
      for (const a of randoms) {
        if (shape.intersect(a.bounding_shape)) {
          console.log(`hit ${a.id}`)
          const d = [
            shape.center_x - a.bounding_shape.center_x, 
            shape.center_y - a.bounding_shape.center_y, 
            shape.center_z - a.bounding_shape.center_z, 
          ];
          const d_mag = Math.sqrt(d[0]*d[0] + d[1]*d[1] + d[2]*d[2]);
          const overlap_temp = shape.radius + a.bounding_shape.radius - d_mag;
          if (overlap_temp > overlap) { 
            overlap = overlap_temp;
            n = [d[0]/d_mag, d[1]/d_mag, d[2]/d_mag]; 
          } 
          intersect = true;
        } // end if
      } // end loop
    } // end loop

    if (intersect) { return {normal: n, overlap: overlap}; }

    return null;
  } // end function

  /**
   * this is basically a tester for now.
   * check to see if any planet or sun position is within [1, 1, 1] of me at [0, 0, 0]
   * and simply print to console.
   */
  spaceship_planet_collision_check() {
    const sun = this.solar_system.sun;
    const planets = this.solar_system.planets;

    // check for sun collision with ship
    let n = []; let overlap = 0; let intersect = false; let name = "";
    for (const shape of this.spaceship.bounding_shape) {
      if (shape.intersect(sun.bounding_shape)) {
        console.log("spaceship hit sun");
        const d = [
          shape.center_x - sun.bounding_shape.center_x, 
          shape.center_y - sun.bounding_shape.center_y, 
          shape.center_z - sun.bounding_shape.center_z, 
        ];
        const d_mag = Math.sqrt(d[0]*d[0] + d[1]*d[1] + d[2]*d[2]);
        const overlap_temp = shape.radius + sun.bounding_shape.radius - d_mag;
        if (overlap_temp > overlap) { 
          overlap = overlap_temp;
          n = [d[0]/d_mag, d[1]/d_mag, d[2]/d_mag]; 
        } 
        intersect = true;
        name = "Sun";
      } // end if
    } // end loop

    if (intersect) { return {normal: n, overlap: overlap, planet: name}; }

    // check for planet collisions
    for (const p of planets) {
      for (const shape of this.spaceship.bounding_shape) {
        if (shape.intersect(p.bounding_shape)) {
          console.log(`hit ${p.data.name}`)
          const d = [
            shape.center_x - p.bounding_shape.center_x, 
            shape.center_y - p.bounding_shape.center_y, 
            shape.center_z - p.bounding_shape.center_z, 
          ];
          const d_mag = Math.sqrt(d[0]*d[0] + d[1]*d[1] + d[2]*d[2]);
          const overlap_temp = shape.radius + p.bounding_shape.radius - d_mag;
          if (overlap_temp > overlap) { 
            overlap = overlap_temp;
            n = [d[0]/d_mag, d[1]/d_mag, d[2]/d_mag]; 
          } 
          intersect = true;
          name = p.data.name;
          break; // stop at the first one.
        } // end if
      } // end loop
    } // end loop

    if (intersect) { return {normal: n, overlap: overlap, planet: name}; }

    return null;
  } // end function


  /**
   * update all transformations in the tree, working your way down.
   * render will call this automatically, but moving it here because
   * position updates are a pain if i can't tweak this! easiest solution for now!
   */
  update_transformations(parent, M_parent) {
    parent.update_transformation_matrix(M_parent);

    // change from super implementation.
    // i need to internally track a position of a node, likely for some basic
    // collision detection && lighting change!
    // everything but the player will need position updates, and that requires ALL transformation matrices.
    // i don't love this -- likely some cleanup of calculation duplication wanted here, but testing
    // to make sure this works at all.
    if (
      !(parent.id === this.spaceship.id) 
      && !(parent.id === this.solar_system.background.id)
      && !(parent instanceof(SceneBuilder.GroupSceneNode))
    ) { // important! all nodes in spaceship should have this id for now...
      const position_transforms = matMul(
        // this.camera.get_projection_matrix(), // this is not wanted for this center point updating.
        this.camera.get_view_matrix(),
        parent.transformation_matrix
      );

      // update the center point and any other things that could effect.
      parent.update_bounding_shape(position_transforms);
    } // end if
    

    if (parent.children) {
      parent.children.forEach((c) => { // drill down the tree
        this.update_transformations(c, parent.transformation_matrix);
      });
    } // end if
  } // end function

  /**
   * update all transformations on the scene.
   */
  update_all_transformations() {
    super.update_all_transformations(); // let parent implementation run
    // update this for lighting
    this.sun_light.position = [this.solar_system.sun.center[0], this.solar_system.sun.center[1], this.solar_system.sun.center[2]];
  } // end function


} // end class
