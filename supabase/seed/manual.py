# Source data for the NH Driver's Manual (DSMV 360, Rev. 11/25) curriculum seed.
# Run:  python3 -I supabase/seed/manual.py > supabase/migrations/0017b_curriculum_seed.sql

SECTIONS = [
  (1, "Driving in New Hampshire", 1, [
    "About This Manual", "New Hampshire Laws", "Licensing Requirements (Driver Education)", "New Residents to NH",
    "Out-of-State Drivers Driving in NH", "Practice Driving", "Required Driver's License Tests", "What to Bring to the Tests",
    "Parental Consent", "Organ Donation"]),
  (2, "Driver's License and Non-Driver ID Information", 4, [
    "Types of Driver Licenses", "License Restrictions (incl. Youth Operators)", "REAL ID", "Non-Driver Identification Cards",
    "Out-of-State Driver's License", "Driver's License Renewal", "Youth Operator \"Under 20\" Law", "Loss of Driving Privileges",
    "Habitual Offenders"]),
  (3, "Dangerous Driving", 7, [
    "Vision", "Fatigue", "Driver Distractions", "Aggressive Driving", "Alcohol, Other Drugs and Driving", "Emotions",
    "Hot Vehicle Information"]),
  (4, "Before Driving", 11, [
    "Vehicle Safety Check", "Adjusting Seat", "Adjusting Vehicle Mirrors", "Using Safety Belts", "Child Passenger Safety Laws",
    "Motorcycle Helmet Use", "Air Bags", "Securing a Load", "Towing a Trailer", "Snow and Ice Removal (Jessica's Law)"]),
  (5, "Basic Driving", 14, [
    "Steering", "Yielding Right-of-Way", "Speed Management", "Communicating and Signaling", "Stopping Distance",
    "Changing Lanes", "Passing", "Backing", "Adjusting to Roadway Conditions", "Rural Road Driving", "Night Driving",
    "Vehicle Warning Systems"]),
  (6, "Rules of the Road", 20, [
    "New Hampshire Rules of the Road", "Traffic Control Devices", "Traffic Signals", "Traffic Signs (colors & shapes)",
    "Warning Signs", "Regulatory Signs", "Route Number Signs", "Guide Signs", "Railroad Crossing Warning Signs",
    "Work Zone Signs", "Pavement Markings"]),
  (7, "General Driving and Parking", 25, [
    "Toll Roads", "Turning and U-Turns", "Reversing Direction", "Intersections", "Multi-lane Roundabouts (Traffic Circles)",
    "Rules for School Buses", "Parking", "Perpendicular and Angle Parking", "Parallel Parking"]),
  (8, "Driving Safely", 30, ["Safe Driving Tips", "Visual Search", "Space Management"]),
  (9, "Accidents and Financial Responsibility", 32, ["Accident Procedures", "Financial Responsibility"]),
  (10, "Driving Emergencies", 34, [
    "Braking", "Swerving", "Accelerating", "Dealing with Skids", "Uneven Surface Drop-Offs", "Vehicle Malfunctions"]),
  (11, "Sharing the Road", 36, [
    "Pedestrians", "Bicyclists", "Motorcycles", "Slow Moving Vehicles", "Large Trucks and Commercial Vehicles (No-Zone)",
    "Emergency Vehicles", "Police/Traffic Stops", "Work Zones"]),
  (12, "Test Your Knowledge", 42, []),
]

# (question no, section id, prompt, draft answer)  — answers drafted from the manual text; staff must review.
Q = [
 (1,"5.4","New Hampshire law requires every motor vehicle driven during the period from ____ to ____ to have their headlights activated.","½ hour after sunset to ½ hour before sunrise"),
 (2,"6.3","Right turns on a red light are permitted after a stop except when ____ or ____.","A sign prohibits a right turn on red, or a red arrow is showing"),
 (3,"4.10","Jessica's law requires a driver to remove all ____ and ____ from a vehicle prior to driving.","Snow and ice"),
 (4,"7.7","The law requires drivers to ____ and ____ when leaving a vehicle unattended.","Turn off the engine and remove the key"),
 (5,"6.4","An eight-sided (octagonal) sign always means ____.","Stop"),
 (6,"5.3","The speed limit when passing a school during school opening is ____.","10 mph below the usual posted speed limit"),
 (7,"9.1","When you are involved in any accident causing death, personal injury, or aggregate damage of over $____, a written report must be filed within ____ days, which must be filed with the ____.","$1,000; 15 days; the Division of Motor Vehicles"),
 (8,"1.7","The N.H. vision test requires that you can read letters and obtain a reading of 20/____.","20/40"),
 (9,"2.8","In New Hampshire a blood alcohol level of ____% is evidence of legal intoxication.","0.08% (0.02% if under 21)"),
 (10,"11.2","Drivers should provide a minimum of ____ feet when passing a bicyclist at 30 miles per hour or less.","3 feet"),
 (11,"11.6","Upon being approached by an emergency vehicle, you should take what action: ____ and ____.","Drive immediately to the right side of the road and stop"),
 (12,"2.7","A driver under the age of 20 is convicted of a motor vehicle violation. How many days will their license be suspended?","20 to 40 days for a first offense"),
 (13,"5.3","The speed limit in a business or urban residence district is ____ MPH.","30"),
 (14,"5.2","If two vehicles enter an uncontrolled intersection at the same time, the vehicle on the ____ has to yield the right-of-way.","Left"),
 (15,"6.4","A rectangular sign indicates a ____.","Traffic regulation or direction to drivers"),
 (16,"6.4","A brown sign means ____.","Tourist and recreation guidance"),
 (17,"6.3","A solid red traffic signal means ____.","Stop before the stop line, crosswalk or intersection and wait for green"),
 (18,"6.4","A yellow warning sign with 5 sides (shaped like a house) indicates: ____","School zone / school crossing"),
 (19,"6.11","On multi-lane highways a dashed white line means ____.","Lanes moving the same direction; you may change lanes when safe"),
 (20,"7.3","If, when driving on a freeway or toll road, you miss your exit you should ____.","Drive to the next exit (never stop, back up or turn around)"),
 (21,"11.6","Fire apparatus responding to an alarm should not be followed closer than ____ feet.","500"),
 (22,"3.5","Any person convicted for the first time of driving under the influence shall lose their license for at least ____.","9 months (up to 2 years)"),
 (23,"5.3","The speed limit in a rural residence district is ____ MPH.","35"),
 (24,"6.4","A diamond shaped sign indicates ____.","Warning — a special hazard ahead"),
 (25,"8.3","The closest, safe following distance is ____.","Four seconds"),
 (26,"3.5","Alcohol and other impairing drugs reduce a driver's ____, ____, and ____.","Judgment, vision and reaction time"),
 (27,"3.5","It is illegal for an operator under 21 years of age to have physical control of a vehicle while having an alcohol concentration of ____% or more.","0.02%"),
 (28,"6.3","A green arrow on a traffic light means ____.","You may turn in the direction of the arrow after yielding to traffic and pedestrians"),
 (29,"5.4","Drivers should signal at least ____ feet before a turn and, on the highway, at least ____ feet before changing lanes or exiting the roadway.","100 feet; 500 feet"),
 (30,"6.4","A green sign indicates ____.","Direction or guidance"),
 (31,"2.1","Drivers do not need a moped license if they already possess a ____ license.","Class A, B, C, D or motorcycle"),
 (32,"6.11","A solid yellow line on your side of the roadway parallel to the yellow center line means ____.","Do not pass"),
 (33,"5.11","When driving at night and another vehicle approaches with their lights on you should: ____","Dim your high beams; look toward the right edge of the road, not into the headlights"),
 (34,"5.3","Speed limits are the maximum speed you may travel under ____ conditions.","Ideal"),
 (35,"6.4","A down pointed triangle sign means ____.","Yield"),
 (36,"1.7","A person with sight in one eye must read the 20/____ line to get a driver license.","20/30"),
 (37,"6.9","When a train is approaching, a driver must stop behind the stop line or not less than ____ feet nor more than ____ feet from the nearest rail.","15 feet; 50 feet"),
 (38,"6.3","What does a flashing yellow traffic light mean?","Slow down and proceed with caution"),
 (39,"6.4","The color of a traffic sign indicates the type of message. Red indicates ____.","Prohibition (stop or do not do something)"),
 (40,"6.3","A solid green traffic light means ____.","You may go if the intersection is clear, yielding to pedestrians and vehicles already in it"),
 (41,"7.6","When approaching a school bus with flashing red lights, you must stop at a distance of ____ feet away.","25"),
 (42,"10.6","If you become stuck in a heavy snowstorm or blizzard, attach a ____ to your vehicle and stay with the vehicle.","Red cloth"),
 (43,"7.7","Parking is not allowed within ____ feet of a fire hydrant.","15"),
 (44,"10.6","Which way should you steer if you have a blowout?","Grip the wheel firmly and keep the vehicle going straight"),
 (45,"6.7","Interstate routes are numbered by code. Even numbers are ____ routes, odd numbers are ____ routes.","West/east; north/south"),
 (46,"5.11","Drive with the headlights on ____ beam to reduce the glaring reflection in thick fog.","Low"),
 (47,"7.7","You should not park the vehicle on the roadway unless it can be seen for a distance of ____ feet.","200"),
 (48,"2.8","If you refuse to take a breath test your license will be ____.","Suspended (loss of driving privileges — implied consent)"),
 (49,"11.1","When it becomes necessary to walk on a roadway, which side should you walk on?","The left side, facing oncoming traffic"),
 (50,"5.4","The correct hand signal for slow or stop is ____.","Left arm extended downward (not covered in the manual text — confirm)"),
 (51,"5.6","The area of the roadway that cannot be seen by looking in your mirrors is known as the ____.","Blind spot"),
 (52,"3.5","What is the only thing that reduces the effects of alcohol?","Time"),
 (53,"1.4","Individuals holding an out-of-state license shall not be issued their NH license until they ____ their out-of-state license.","Surrender"),
 (54,"2.1","A motor-driven cycle has an engine which produces no greater than ____ horsepower.","5 (brake horsepower)"),
 (55,"2.2","Youth operators must not drive a vehicle with more people than there are ____.","Seat belts (safety restraints)"),
 (56,"2.2","A \"B\" restriction on a license means that the driver must ____.","Wear corrective lenses"),
 (57,"11.7","Anyone driving a motor vehicle in New Hampshire must have in their possession a valid ____ and ____.","Driver's license and vehicle registration"),
 (58,"7.5","Drivers should ____ to traffic already traveling in a roundabout.","Yield"),
 (59,"3.5","What does BAC stand for?","Blood Alcohol Concentration"),
 (60,"10.6","If the accelerator (gas pedal) gets stuck, a driver should ____.","Shift to neutral, brake firmly, pull off when safe and turn off the engine"),
 (61,"10.4","Skidding is caused by ____.","Driving too fast for conditions, stopping too suddenly, or tires losing grip on the road"),
 (62,"11.1","The driver of every vehicle shall ____ for a person crossing the street who is being led by a guide dog or holding a white cane with a red tip.","Come to a complete stop"),
 (63,"6.4","A pennant-shaped sign located on the left-hand side of the road points to the beginning of a ____.","No-passing zone"),
 (64,"7.2","To make a right turn, you should be in the ____ lane.","Right-most"),
 (65,"11.5","The ____ is the area around large trucks or buses where vehicles disappear from the commercial driver's view into blind spots.","No-Zone"),
 (66,"7.7","Do not park within ____ feet of a crosswalk at an intersection.","20"),
 (67,"11.1","When you walk on the roadway at night you should always ____.","Wear white or light-colored clothing or carry a light"),
 (68,"2.2","An \"E\" restriction on a license means an ____ must be used.","Automatic transmission"),
 (69,"11.2","Persons riding a bicycle must ride on the ____ side of the roadway.","Right (in the direction of traffic)"),
 (70,"1.4","New residents are allowed ____ days to obtain their New Hampshire driver's license.","60"),
 (71,"6.3","What should you do when the traffic light changes from green to yellow?","Prepare to stop — the light is about to turn red"),
 (72,"6.3","A red arrow on a traffic light means?","Do not enter the intersection unless other signals permit it"),
 (73,"2.2","Youth operators may not operate a vehicle between the hours of ____ and ____ before their 18th birthday.","1:00 am and 4:00 am"),
 (74,"7.7","Parking is not allowed within ____ feet of a stop sign.","30"),
 (75,"5.5","The distance you travel from when you see danger until you step on the brake pedal is called ____.","Perception and reaction distance"),
 (76,"6.4","A white sign indicates ____.","A law or rule of the road"),
 (77,"6.4","A cross buck sign means ____.","Railroad crossing"),
 (78,"5.3","What is the slowest you may travel on a New Hampshire interstate highway in good weather?","45 mph"),
 (79,"6.4","What is indicated on a yellow sign?","General warning"),
 (80,"2.6","New Hampshire driver's licenses expire every ____ on the applicant's ____.","5 years; birthday"),
 (81,"5.7","Passing on a two-way road is permitted when indicated by ____ and/or ____.","Signs and road (pavement) markings"),
 (82,"2.1","To operate a motorcycle, you must have a ____.","Motorcycle license"),
 (83,"5.5","The distance you travel while operating your brakes to bring your vehicle to a stop is called ____.","Braking distance"),
 (84,"11.2","Are bicyclists subject to the same laws and rules as automobile drivers?","Yes"),
 (85,"2.1","What is the heaviest vehicle you may operate with your operator's license?","26,000 lbs gross vehicle weight (Class D)"),
 (86,"2.2","Youth operators may only have one nonfamily passenger under 25 for the first ____ months after their license is issued.","6"),
 (87,"1.6","What is the youngest age one may legally practice drive a vehicle in New Hampshire?","15½"),
 (88,"1.6","Someone who is practice driving must be accompanied by a person seated on the front seat who is at least ____ and holds a ____.","25 years old; valid driver's license"),
 (89,"4.4","Your safety belt will keep you from ____, thereby helping you to keep control of the vehicle.","Being thrown from the vehicle"),
 (90,"4.5","New Hampshire law requires people to wear a safety belt or be restrained in a safety seat until ____ years of age.","18"),
 (91,"4.6","New Hampshire law requires operators and/or passengers on a motorcycle to wear an approved helmet until ____ years of age.","18"),
 (92,"6.1","A ____ directing traffic overrules any traffic light or sign and must be obeyed.","Police officer"),
 (93,"6.11","A yellow line on the left edge of a street or roadway indicates ____.","The left edge of a one-way road"),
 (94,"11.1","A ____ has the right of way over all vehicles at intersections and crosswalks.","Pedestrian"),
 (95,"7.2","When making a turn at an intersection, you should turn into the lane that is ____ to you.","Closest"),
 (96,"5.4","You should signal before you change directions. Name five times signals should be used.","Changing lanes; turning at an intersection; entering or leaving a highway; pulling away from a curb; passing (also driveways, merging, pulling over)"),
 (97,"6.3","What does a flashing red light mean?","Come to a complete stop, then proceed when safe, yielding the right-of-way"),
 (98,"6.4","What does an orange sign indicate?","Road repair (work zone) warning"),
 (99,"5.5","When you double your speed, the stopping distance is nearly ____ times greater.","4"),
 (100,"5.9","Hydroplaning is when ____.","The tires ride up on water and lose contact with the road"),
]

# Standard 15-class curriculum: (class_no, label, title, refs, has_test, is_final, questions)
STD = [
 (1,"Driving in NH & Licenses","Sec 1 Driving in NH + Sec 2 Licenses & ID (youth operator rules)",["1","2"],True,False,10),
 (2,"Dangerous Driving I","Sec 3: vision, fatigue, distractions, aggressive driving",["3.1","3.2","3.3","3.4"],True,False,10),
 (3,"Dangerous Driving II","Sec 3 cont.: alcohol & other drugs, emotions, hot vehicles",["3.5","3.6","3.7"],True,False,10),
 (4,"Before Driving","Sec 4: safety check, seat, mirrors, belts, child seats, airbags, loads, trailers, snow & ice",["4"],True,False,10),
 (5,"Basic Driving I","Sec 5 pt 1: steering, right-of-way, speed, signaling, stopping distance",["5.1","5.2","5.3","5.4","5.5"],True,False,10),
 (6,"Basic Driving II","Sec 5 pt 2: lane changes, passing, backing, road conditions, rural, night, warning systems",["5.6","5.7","5.8","5.9","5.10","5.11","5.12"],True,False,10),
 (7,"Rules of the Road I","Sec 6 pt 1: traffic signals, sign colors/shapes, warning/regulatory/route/guide signs",["6.1","6.2","6.3","6.4","6.5","6.6","6.7","6.8"],True,False,10),
 (8,"Rules of the Road II","Sec 6 pt 2: railroad crossings, work zone signs, pavement markings",["6.9","6.10","6.11"],True,False,10),
 (9,"General Driving","Sec 7 pt 1: toll roads, turns & U-turns, reversing direction, intersections, roundabouts, school buses",["7.1","7.2","7.3","7.4","7.5","7.6"],True,False,10),
 (10,"Parking","Sec 7 pt 2: parking rules, perpendicular/angle and parallel parking",["7.7","7.8","7.9"],True,False,10),
 (11,"Driving Safely","Sec 8: visual search, space management",["8"],True,False,10),
 (12,"Accidents & Emergencies","Sec 9 Accidents & Financial Responsibility + Sec 10 Driving Emergencies",["9","10"],True,False,10),
 (13,"Sharing the Road I","Sec 11 pt 1: pedestrians, bicyclists, motorcycles, slow-moving vehicles",["11.1","11.2","11.3","11.4"],True,False,10),
 (14,"Sharing the Road II","Sec 11 pt 2: large trucks/No-Zone, emergency vehicles, police stops, work zones",["11.5","11.6","11.7","11.8"],True,False,10),
 (15,"Final","Sec 12 full review + final exam",["12"],True,True,80),
]

def q(s): return "'" + s.replace("'", "''") + "'"

out = ["-- Generated by supabase/seed/manual.py — NH Driver's Manual (DSMV 360, Rev. 11/25)", "select set_config('app.seeding', 'on', true);"]
sort = 0
rows = []
for no, title, page, subs in SECTIONS:
    sort += 1
    rows.append(f"({q(str(no))},{no},null,{q(title)},{page},{sort * 100})")
    for i, st in enumerate(subs, 1):
        rows.append(f"({q(f'{no}.{i}')},{no},{q(str(no))},{q(st)},null,{sort * 100 + i})")
out.append("insert into manual_sections(id, section_no, parent_id, title, page, sort) values\n" + ",\n".join(rows) + ";")
out.append("insert into question_bank(section_id, prompt, answer, answer_status, source, source_no) values\n" +
           ",\n".join(f"({q(sec)},{q(prompt)},{q(ans)},'needs_review','manual_s12',{n})" for n, sec, prompt, ans in Q) + ";")
out.append("do $$ declare cid uuid; vid uuid; useq int; begin")
out.append("  insert into curricula(name, description, is_default) values ('Standard 15-class', 'NH Driver''s Manual (DSMV 360, Rev. 11/25) covered across 15 two-hour classes.', false) returning id into cid;")
out.append("  insert into curriculum_versions(curriculum_id, version_no, status, notes) values (cid, 1, 'draft', 'Seeded from the 15-class plan') returning id into vid;")
for cno, label, title, refs, test, final, qs in STD:
    out.append(f"  insert into curriculum_units(version_id, class_no, sort, label, title, has_test, is_final, questions) values (vid, {cno}, {cno}, {q(label)}, {q(title)}, {str(test).lower()}, {str(final).lower()}, {qs}) returning seq into useq;")
    for r in refs:
        out.append(f"  insert into unit_manual_refs(unit_seq, section_id) values (useq, {q(r)});")
out.append("  update curriculum_versions set status = 'published', published_at = now() where id = vid;")
out.append("end $$;")
# Draft v2 of the textbook outline, ready for staff to tag each chapter with the manual sections it covers.
out.append("""do $$ declare cid uuid; src uuid; nv uuid; u record; ns int; begin
  select v.curriculum_id, v.id into cid, src from curriculum_versions v where v.status = 'legacy' limit 1;
  insert into curriculum_versions(curriculum_id, version_no, status, notes, created_by)
    values (cid, 2, 'draft', 'Copy of the textbook outline. Tag each chapter with the manual sections it covers, then publish.', null) returning id into nv;
  for u in select * from curriculum_units where version_id = src order by sort loop
    insert into curriculum_units(version_id, class_no, sort, label, title, has_test, is_final, questions, reading)
      values (nv, u.class_no, u.sort, u.label, u.title, u.has_test, u.is_final, u.questions, u.reading) returning seq into ns;
  end loop;
end $$;""")
print("\n".join(out))
