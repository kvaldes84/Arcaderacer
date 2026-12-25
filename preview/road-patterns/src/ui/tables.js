export function createTable(headings, rows) {
  const table = document.createElement('table');
  table.className = 'cup-table';
  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  for (const heading of headings) {
    const cell = document.createElement('th');
    cell.textContent = heading;
    headerRow.append(cell);
  }
  thead.append(headerRow);
  table.append(thead);

  const tbody = document.createElement('tbody');
  for (const row of rows) {
    const tr = document.createElement('tr');
    if (row.highlight) tr.classList.add('you');
    for (const value of row.cells) {
      const cell = document.createElement('td');
      cell.textContent = String(value);
      tr.append(cell);
    }
    tbody.append(tr);
  }
  table.append(tbody);
  return table;
}

export function ordinal(place) {
  const mod100 = place % 100;
  if (mod100 >= 11 && mod100 <= 13) return place + 'TH';
  const suffix = place % 10 === 1 ? 'ST' : place % 10 === 2 ? 'ND' : place % 10 === 3 ? 'RD' : 'TH';
  return place + suffix;
}
