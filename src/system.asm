; LC-3 trap and exception handlers for the VS Code simulator.
.ORIG x0020
    .FILL ReadChar
    .FILL WriteChar
    .FILL WriteString
    .FILL ReadWithPrompt
    .FILL WritePacked
    .FILL StopMachine
.END

.ORIG x0100
    .FILL PrivilegeFault
    .FILL IllegalOpcode
    .FILL AccessFault
.END

.ORIG x0180
    .FILL IgnoreKeyboard
.END

.ORIG x0200
ReadChar
    LDI R0, KeyboardData
    RTI

WriteChar
    STI R0, DisplayData
    RTI

WriteString
    ADD R6, R6, #-2
    STR R0, R6, #0
    STR R1, R6, #1
    ADD R1, R0, #0
WriteNext
    LDR R0, R1, #0
    BRz WriteDone
    STI R0, DisplayData
    ADD R1, R1, #1
    BR WriteNext
WriteDone
    LDR R0, R6, #0
    LDR R1, R6, #1
    ADD R6, R6, #2
    RTI

ReadWithPrompt
    LEA R0, Prompt
    PUTS
    GETC
    OUT
    RTI

WritePacked
    ADD R6, R6, #-5
    STR R0, R6, #0
    STR R1, R6, #1
    STR R2, R6, #2
    STR R3, R6, #3
    STR R4, R6, #4
    ADD R1, R0, #0
PackedNext
    LDR R2, R1, #0
    BRz PackedDone
    LD R4, ByteMask
    AND R0, R2, R4
    BRz UnpackHigh
    STI R0, DisplayData
UnpackHigh
    AND R0, R0, #0
    AND R3, R3, #0
    ADD R3, R3, #8
PackedBit
    ADD R0, R0, R0
    ADD R2, R2, #0
    BRzp PackedShift
    ADD R0, R0, #1
PackedShift
    ADD R2, R2, R2
    ADD R3, R3, #-1
    BRp PackedBit
    ADD R0, R0, #0
    BRz PackedAdvance
    STI R0, DisplayData
PackedAdvance
    ADD R1, R1, #1
    BR PackedNext
PackedDone
    LDR R0, R6, #0
    LDR R1, R6, #1
    LDR R2, R6, #2
    LDR R3, R6, #3
    LDR R4, R6, #4
    ADD R6, R6, #5
    RTI

IgnoreKeyboard
    ADD R6, R6, #-1
    STR R0, R6, #0
    LDI R0, KeyboardData
    LDR R0, R6, #0
    ADD R6, R6, #1
    RTI

BadTrap
    LEA R0, TrapMessage
    BR StopWithMessage
PrivilegeFault
    LEA R0, PrivilegeMessage
    BR StopWithMessage
IllegalOpcode
    LEA R0, OpcodeMessage
    BR StopWithMessage
AccessFault
    LEA R0, AccessMessage
StopWithMessage
    PUTS
StopMachine
    LEA R0, HaltMessage
    PUTS
    LDI R0, MachineControl
    LD R1, ClockMask
    AND R0, R0, R1
    STI R0, MachineControl
    BR StopMachine

KeyboardData    .FILL xFE02
DisplayData     .FILL xFE06
MachineControl  .FILL xFFFE
ByteMask        .FILL x00FF
ClockMask       .FILL x7FFF
Prompt           .STRINGZ "\nInput a character> "
HaltMessage      .STRINGZ "\n\n--- Halting the LC-3 ---\n\n"
TrapMessage      .STRINGZ "\n\n--- Undefined trap executed ---\n\n"
PrivilegeMessage .STRINGZ "\n\n--- Privilege violation ---\n\n"
OpcodeMessage    .STRINGZ "\n\n--- Illegal opcode ---\n\n"
AccessMessage    .STRINGZ "\n\n--- Access violation ---\n\n"
.END
