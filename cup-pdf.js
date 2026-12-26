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
    let y;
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
      y = margin + cardHeight + 10;
    }
    function heading(name) {
      doc.setFont('helvetica','bold').setFontSize(12).setTextColor(ink);
      const lines = doc.splitTextToSize(name,content-10);
      const headingHeight = lines.length * 5 + 6;
      doc.setFillColor(orange).roundedRect(margin,y,content,headingHeight,3,3,'F');
      doc.text(lines,margin+5,y+7);
      y += headingHeight + 2;
    }
    header();
    for (const {name, rows} of sections) {
      if (y + 22 > height - margin) { doc.addPage(); header(); }
      heading(name);
      for (const [index,row] of rows.entries()) {
        doc.setFont('helvetica','normal').setFontSize(11);
        const lines = doc.splitTextToSize(row,content-8);
        const rowHeight = Math.max(9,lines.length*5+4);
        if (y + rowHeight > height - margin) {
          doc.addPage();
          header();
          heading(name + ' (forts.)');
          doc.setFont('helvetica','normal').setFontSize(11);
        }
        doc.setFillColor(index % 2 ? '#e7e7ec' : '#ffffff');
        doc.roundedRect(margin,y,content,rowHeight,2,2,'F');
        doc.setTextColor('#171717');
        doc.text(lines,margin+4,y+6);
        y += rowHeight + 1;
      }
      y += 7;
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
