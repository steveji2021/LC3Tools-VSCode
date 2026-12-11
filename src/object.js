'use strict'

// LC3Tools v1.1 object stream. Words and source lengths are little-endian.
const header = Buffer.from([0x1c, 0x30, 0x15, 0xc0, 0x01, 0x01, 0x01])

function encodeObject(records) {
  const chunks = [header]
  for (const { value, origin, text } of records) {
    const source = Buffer.from(text ?? '', 'utf8')
    const record = Buffer.alloc(7)
    record.writeUInt16LE(value)
    record[2] = Number(origin)
    record.writeUInt32LE(source.length, 3)
    chunks.push(record, source)
  }
  return Buffer.concat(chunks)
}

function decodeObject(buffer) {
  if (!buffer.subarray(0, header.length).equals(header)) {
    throw new Error('Expected an LC3Tools v1.1 object file')
  }
  const records = []
  let address
  for (let offset = header.length; offset < buffer.length;) {
    if (buffer.length - offset < 7) throw new Error('Truncated object record')
    const value = buffer.readUInt16LE(offset)
    const flag = buffer[offset + 2]
    const length = buffer.readUInt32LE(offset + 3)
    offset += 7
    if (flag > 1 || length > buffer.length - offset) throw new Error('Invalid object record')
    if (flag) address = value
    else {
      if (address === undefined || address > 65535) throw new Error('Object word lies outside a memory segment')
      address++
    }
    records.push({ value, origin: Boolean(flag), text: buffer.toString('utf8', offset, offset + length) })
    offset += length
  }
  if (!records.length) throw new Error('Object contains no origin')
  return records
}

module.exports = { encodeObject, decodeObject }
