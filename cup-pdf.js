(() => {
  window.createCupPdf = ({cup, label, sections}) => {
    const Pdf = window.jspdf?.jsPDF;
    if (!Pdf) throw Error('PDF-verktyget kunde inte laddas. Ladda om sidan och försök igen.');
    const doc = new Pdf({unit:'mm', format:'a4', compress:true});
    const width = doc.internal.pageSize.getWidth();
    const height = doc.internal.pageSize.getHeight();
    const margin = 16;
    const content = width - 2 * margin;
    const title = `${label} – ${cup.name}`;
    const stamp = new Date().toLocaleString('sv-SE', {timeZone:'Europe/Stockholm',dateStyle:'short',timeStyle:'short'});
    let y;
    function header() {
      doc.setFillColor('#FF581C');
      doc.rect(0,0,width,4,'F');
      doc.setFont('helvetica','bold').setFontSize(20).setTextColor('#171717');
      const lines = doc.splitTextToSize(title,content);
      doc.text(lines,margin,19);
      y = 19 + lines.length * 8;
      doc.setFont('helvetica','normal').setFontSize(10).setTextColor('#525252');
      doc.text(`IKSU Brännboll · ${cup.year} · Skapad ${stamp}`,margin,y);
      y += 11;
    }
    function heading(name) {
      doc.setFillColor('#FF581C');
      doc.roundedRect(margin,y,content,9,2,2,'F');
      doc.setFont('helvetica','bold').setFontSize(12).setTextColor('#171717');
      doc.text(name,margin+4,y+6);
      y += 10;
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
        doc.setFillColor(index % 2 ? '#f0f0f0' : '#fafafa');
        doc.rect(margin,y,content,rowHeight,'F');
        doc.setTextColor('#171717');
        doc.text(lines,margin+4,y+6);
        y += rowHeight;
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
