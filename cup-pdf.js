(() => {
  async function whiteLogo() {
    const logo = new Image();
    logo.src = document.querySelector('#sidebar .brand img').src;
    try { await logo.decode(); }
    catch { throw Error('IKSU-logotypen kunde inte laddas. Försök igen.'); }
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = Math.round(canvas.width * logo.naturalHeight / logo.naturalWidth);
    const context = canvas.getContext('2d');
    context.drawImage(logo,0,0,canvas.width,canvas.height);
    context.globalCompositeOperation = 'source-in';
    context.fillStyle = '#fff';
    context.fillRect(0,0,canvas.width,canvas.height);
    return canvas;
  }

  window.createCupPdf = async ({cup, label, sections}) => {
    const Pdf = window.jspdf?.jsPDF;
    if (!Pdf) throw Error('PDF-verktyget kunde inte laddas. Ladda om sidan och försök igen.');
    const logo = await whiteLogo();
    const doc = new Pdf({unit:'mm', format:'a4', compress:true});
    const width = doc.internal.pageSize.getWidth();
    const height = doc.internal.pageSize.getHeight();
    const margin = 16;
    const content = width - 2 * margin;
    const title = `${label} – ${cup.name}`;
    const stamp = new Date().toLocaleString('sv-SE', {timeZone:'Europe/Stockholm',dateStyle:'short',timeStyle:'short'});
    const orange = '#FF581C';
    const ink = '#171717';
    const gutter = 6;
    const columnWidth = (content - gutter) / 2;
    const bottom = height - margin;
    function header() {
      const logoWidth = 27;
      const titleWidth = content - logoWidth - 23;
      doc.setFont('helvetica','bold').setFontSize(20);
      const lines = doc.splitTextToSize(title,titleWidth);
      const cardHeight = Math.max(39, 28 + lines.length * 8);
      doc.setFillColor('#f1f1f5').rect(0,0,width,height,'F');
      doc.setFillColor('#111111').roundedRect(margin,margin,content,cardHeight,5,5,'F');
      doc.setFillColor(orange).roundedRect(margin+7,margin+7,13,2,1,1,'F');
      doc.setTextColor('#ffffff');
      doc.text(lines,margin+7,margin+18);
      const logoHeight = logoWidth * logo.height / logo.width;
      doc.addImage(logo,'PNG',width-margin-logoWidth-7,margin+(cardHeight-logoHeight)/2,logoWidth,logoHeight,'iksu-logo');
      doc.setFont('helvetica','normal').setFontSize(10).setTextColor('#dddddd');
      doc.text(`Säsong ${cup.year} · Skapad ${stamp}`,margin+7,margin+cardHeight-8);
      return margin + cardHeight + 10;
    }
    function headingLines(name) {
      doc.setFont('helvetica','bold').setFontSize(12);
      return doc.splitTextToSize(name,columnWidth-10);
    }
    function headingHeight(lines) { return lines.length * 5 + 6; }
    function rowLayout(row) {
      doc.setFont('helvetica','normal').setFontSize(11);
      const lines = doc.splitTextToSize(row,columnWidth-8);
      return {lines, height: Math.max(9,lines.length*5+4)};
    }
    function nextPage() {
      doc.addPage();
      return header();
    }

    const top = header();
    let y = top;
    for (let i=0; i<sections.length; i+=2) {
      const pair = sections.slice(i,i+2).map(({name,rows}) => ({
        name, rows: rows.map(rowLayout), heading: headingLines(name), index: 0
      }));
      const pairHeight = Math.max(...pair.map(column =>
        headingHeight(column.heading) + 2 + column.rows.reduce((sum,row) => sum + row.height + 1,0)));
      const minimumHeight = Math.max(...pair.map(column =>
        headingHeight(column.heading) + 2 + (column.rows[0]?.height || 0)));
      const required = pairHeight <= bottom-top ? pairHeight : minimumHeight;
      if (y + required > bottom) y = nextPage();

      do {
        let end = y;
        for (const [position,column] of pair.entries()) {
          if (column.index >= column.rows.length) continue;
          const x = margin + position * (columnWidth + gutter);
          const lines = column.index ? headingLines(column.name + ' (forts.)') : column.heading;
          const size = headingHeight(lines);
          let cursor = y + size + 2;
          doc.setFillColor(orange).roundedRect(x,y,columnWidth,size,3,3,'F');
          doc.setFont('helvetica','bold').setFontSize(12).setTextColor(ink);
          doc.text(lines,x+5,y+7);
          doc.setFont('helvetica','normal').setFontSize(11);
          while (column.index < column.rows.length) {
            const row = column.rows[column.index];
            if (cursor + row.height > bottom) {
              if (y === top && cursor === y + size + 2) throw Error('En PDF-rad är för lång för att rymmas på en sida.');
              break;
            }
            doc.setFillColor(column.index % 2 ? '#e7e7ec' : '#ffffff');
            doc.roundedRect(x,cursor,columnWidth,row.height,2,2,'F');
            doc.text(row.lines,x+4,cursor+6);
            cursor += row.height + 1;
            column.index++;
          }
          end = Math.max(end,cursor);
        }
        y = pair.some(column => column.index < column.rows.length) ? nextPage() : end + 7;
      } while (pair.some(column => column.index < column.rows.length));
    }
    const pages = doc.getNumberOfPages();
    for (let page=1; page<=pages; page++) {
      doc.setPage(page).setFontSize(9).setTextColor('#525252');
      doc.text(`${page} / ${pages}`,width-margin,height-9,{align:'right'});
    }
    doc.setProperties({title,author:'IKSU Brännboll'});
    const filename = `${cup.name}-${cup.year}-${label}.pdf`.replace(/[\\/:*?"<>|\x00-\x1f]/g,'-');
    return new File([doc.output('blob')],filename,{type:'application/pdf'});
  };
})();
