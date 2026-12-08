[out:json][timeout:45];
area(id:3600092277)->.bma;
rel(area.bma)[route~"^(subway|light_rail|monorail|train)$"]->.routes;
(
  nwr(area.bma)[railway=station];
  nwr(area.bma)[railway=platform];
  nwr(area.bma)[public_transport=platform][train=yes];
  nwr(area.bma)[public_transport=platform][subway=yes];
  nwr(area.bma)[public_transport=platform][light_rail=yes];
  nwr(area.bma)[public_transport=platform][monorail=yes];
  nwr(r.routes:"platform")(area.bma)[public_transport=platform];
)->.stops;
.stops out geom;
.routes out body;
