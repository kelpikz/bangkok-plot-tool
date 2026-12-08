[out:json][timeout:35];
area(id:3600092277)->.bma;
node(area.bma)[railway=station][ref~"(^|;)(RN|RW|YL|PK)[0-9]+" ]->.stops;
(
  nwr(around.stops:125)[public_transport=platform][bus!=yes][tram!=yes][ferry!=yes];
  nwr(around.stops:125)[indoor=area]["railway:platform"];
);
out geom;
