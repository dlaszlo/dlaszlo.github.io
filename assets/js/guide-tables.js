// Reuse the column headings as labels when a wide table stacks on a phone.
for (const table of document.querySelectorAll('.content .table-wrapper > table')) {
  const headers = table.tHead?.rows[0]?.cells;
  const body = table.tBodies[0];
  if (!headers || headers.length < 3 || !body) continue;
  if (Array.from(body.rows).some(row => row.cells.length !== headers.length)) continue;

  for (const row of body.rows) {
    for (const cell of row.cells) {
      cell.dataset.label = headers[cell.cellIndex].textContent.trim();
    }
  }
  table.classList.add('guide-stack');
}
