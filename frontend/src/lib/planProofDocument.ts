export interface PlanProofDocumentData {
  commitment: string;
  salt: string;
  createdAt: string;
  transactionHash: string;
  address: string;
}

export async function createPlanProofDocument(data: PlanProofDocumentData): Promise<Blob> {
  const { Document, HeadingLevel, Packer, Paragraph, TextRun } = await import('docx');
  const documentFile = new Document({
    creator: 'PowerCircle',
    title: 'PowerCircle Energy Plan Proof',
    description: 'Private verification record for a Stellar Testnet energy-plan commitment.',
    sections: [{ children: [
      new Paragraph({ text: 'PowerCircle Energy Plan Proof', heading: HeadingLevel.TITLE }),
      new Paragraph({ children: [new TextRun({ text: 'Keep this document private. ', bold: true, color: 'A4262C' }), new TextRun('It contains the salt needed to verify your plan fingerprint. It does not contain your appliance list or meter readings.')] }),
      new Paragraph({ text: 'Stellar record', heading: HeadingLevel.HEADING_1 }),
      new Paragraph({ children: [new TextRun({ text: 'Network: ', bold: true }), new TextRun('Stellar Testnet')] }),
      new Paragraph({ children: [new TextRun({ text: 'Transaction hash: ', bold: true }), new TextRun(data.transactionHash)] }),
      new Paragraph({ children: [new TextRun({ text: 'Transaction link: ', bold: true }), new TextRun(`https://stellar.expert/explorer/testnet/tx/${data.transactionHash}`)] }),
      new Paragraph({ children: [new TextRun({ text: 'Wallet address: ', bold: true }), new TextRun(data.address)] }),
      new Paragraph({ children: [new TextRun({ text: 'Recorded at: ', bold: true }), new TextRun(data.createdAt)] }),
      new Paragraph({ text: 'Private plan verification data', heading: HeadingLevel.HEADING_1 }),
      new Paragraph({ children: [new TextRun({ text: 'SHA-256 plan fingerprint: ', bold: true }), new TextRun(data.commitment)] }),
      new Paragraph({ children: [new TextRun({ text: 'Private salt: ', bold: true }), new TextRun(data.salt)] }),
      new Paragraph({ text: 'Keep this salt with the exact browser-saved plan. The fingerprint, wallet address, and transaction details are public on Testnet. This record is not a payment and does not transfer tokens.' }),
    ] }],
  });
  return Packer.toBlob(documentFile);
}
