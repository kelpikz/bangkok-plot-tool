const licences = `${import.meta.env.BASE_URL}licences/`;

export function Credits() {
  return (
    <aside className="credits" aria-label="Search data credits">
      <details>
        <summary>Data licences</summary>
        <ul>
          <li><a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</a></li>
          <li><a href={`${licences}Apache-2.0.txt`}>Apache 2.0</a></li>
          <li><a href={`${licences}CDLA-Permissive-2.0.txt`}>CDLA Permissive 2.0</a></li>
          <li><a href={`${licences}NOTICE-Foursquare.html`}>Foursquare notice</a></li>
        </ul>
      </details>
      <div>
        Search data from <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>,{' '}
        <a href="https://protomaps.com/">Protomaps</a>, and{' '}
        <a href="https://docs.overturemaps.org/attribution/">Overture Maps Foundation</a>{' '}
        (<a href="https://www.geoboundaries.org/">geoBoundaries</a>).
      </div>
      <div>Land-ownership outlines: BMA CPUD (CITY_DATA).</div>
      <div>Parcel data: Bangkok Metropolitan Administration (BMA).</div>
    </aside>
  );
}
